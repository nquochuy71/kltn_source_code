import { afterEach, describe, expect, it, vi } from "vitest";
import { createGeminiProvider, createOpenAiCompatibleProvider, type AiProviderInput } from "../provider";
import { AiProviderRequestError, assertProviderPayload } from "../provider-error";

const input: AiProviderInput = {
  systemPrompt: "Demo", message: "Đếm công việc demo", domain: "tasks", intent: "DATA_QUERY", allowedDomainLabels: ["Công việc"],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sse = (body: unknown) => new Response(`data: ${JSON.stringify(body)}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const openRouter = () => createOpenAiCompatibleProvider("demo-model", "test-key", "https://example.test/chat/completions", "OpenRouter", "openrouter");

afterEach(() => vi.unstubAllGlobals());

describe("provider response contracts", () => {
  it("shows actual daily capacity and wait without exposing raw Google diagnostics", () => {
    let error: unknown;
    try { assertProviderPayload({ error: { code: 429, message: "PRIVATE_GOOGLE_TEXT", details: [
      { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{
        quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "20", quotaDimensions: { project: "PRIVATE_PROJECT" },
      }] },
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "41535s" },
    ] } }, "Gemini", 429); } catch (failure) { error = failure; }
    expect(error).toBeInstanceOf(AiProviderRequestError);
    expect(error).toMatchObject({ errorOrigin: "upstream", rateLimitKind: "quota", quotaLimits: [{ unit: "requests", windowMs: 86_400_000, limit: 20 }] });
    expect((error as AiProviderRequestError).userMessage).toContain("20 lượt gọi/ngày");
    expect((error as AiProviderRequestError).userMessage).toContain("11 giờ 33 phút");
    expect(JSON.stringify(error)).not.toMatch(/PRIVATE_GOOGLE_TEXT|PRIVATE_PROJECT/);
  });
  it("reads a provider error inside HTTP 200 instead of reporting missing choices", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ error: { code: 400, message: "private sk-or-v1-secret invalid tool argument" } }));
    vi.stubGlobal("fetch", fetchMock);
    const error = await openRouter().generate(input).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(AiProviderRequestError);
    expect(error).toMatchObject({ upstreamStatus: 400, upstreamCode: 400 });
    expect(String(error)).not.toContain("sk-or-v1-secret");
    expect(String(error)).not.toContain("choices");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("retries one transient embedded error and accepts the subsequent response", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ error: { code: 503, message: "upstream busy" } }))
      .mockResolvedValueOnce(json({ choices: [{ message: { role: "assistant", content: "Phản hồi demo." } }] }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await openRouter().generate(input)).text).toBe("Phản hồi demo.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("recognizes SSE returned to a non-streaming request", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(sse({ choices: [{ delta: { content: "Dữ liệu demo." } }] })));
    expect((await openRouter().generate(input)).text).toBe("Dữ liệu demo.");
  });

  it("recognizes JSON returned to a streaming request", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(json({ choices: [{ message: { content: "Dữ liệu demo." } }] })));
    const onTextDelta = vi.fn();
    expect((await openRouter().generate({ ...input, onTextDelta })).text).toBe("Dữ liệu demo.");
    expect(onTextDelta).toHaveBeenCalledWith("Dữ liệu demo.");
  });

  it("preserves typed SSE provider errors without swallowing them as invalid JSON", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sse({ error: { code: 401, message: "private key" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(openRouter().generate({ ...input, onTextDelta: vi.fn() })).rejects.toMatchObject({ code: "AI_PROVIDER_ERROR", upstreamStatus: 401 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not retry a stream after already delivering text", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      'data: {"choices":[{"delta":{"content":"Một phần"}}]}\n\ndata: {"error":{"code":503}}\n\n',
      { headers: { "content-type": "text/event-stream" } },
    ));
    vi.stubGlobal("fetch", fetchMock);
    const onTextDelta = vi.fn();
    await expect(openRouter().generate({ ...input, onTextDelta })).rejects.toMatchObject({ upstreamStatus: 503 });
    expect(onTextDelta).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("caps retries when choices are absent", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ id: "no-result" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(openRouter().generate(input)).rejects.toMatchObject({ code: "AI_EMPTY_RESPONSE" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("merges consecutive user turns in Gemini history after failed requests", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ candidates: [{ content: { role: "model", parts: [{ text: "Demo" }] } }] }));
    vi.stubGlobal("fetch", fetchMock);
    await createGeminiProvider("gemini-3.5-flash", "test-key").generate({
      ...input, history: [{ role: "user", content: "Lượt bị lỗi" }, { role: "user", content: "Thử lại" }],
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.contents).toHaveLength(1);
    expect(body.contents[0].parts).toHaveLength(3);
    expect(body.generation_config.temperature).toBeUndefined();
  });

  it("preserves Gemini function call IDs and thought signatures on continuation", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ candidates: [{ content: { role: "model", parts: [{
        functionCall: { id: "gemini-call-1", name: "query_records", args: { resource: "task" } }, thoughtSignature: "demo-signature",
      }] } }] }))
      .mockResolvedValueOnce(json({ candidates: [{ content: { role: "model", parts: [{ text: "Dữ liệu demo" }] } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createGeminiProvider("gemini-3.5-flash", "test-key");
    const first = await provider.generate(input);
    await provider.continueWithFunctionResults(input, first.continuationState, [{ name: "query_records", response: { count: 3 } }]);
    const body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(body.contents.at(-1).parts[0].functionResponse.id).toBe("gemini-call-1");
    expect(body.contents.at(-2).parts[0].thoughtSignature).toBe("demo-signature");
  });

  it("handles JSON errors from Gemini streaming endpoint without leaking the raw message", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ error: { code: 400, message: "Request contains private details" } }, 400));
    vi.stubGlobal("fetch", fetchMock);
    await expect(createGeminiProvider("gemini-3.5-flash", "test-key").generate({ ...input, onTextDelta: vi.fn() })).rejects.toMatchObject({ upstreamStatus: 400 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
