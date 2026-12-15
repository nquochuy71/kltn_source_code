import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOpenAiCompatibleProvider, type AiProviderInput } from "../provider";
import { aiProviderRetryDelay, AiProviderRequestError, assertProviderPayload, parseRetryAfterMs } from "../provider-error";
import { estimateProviderTokenReservation, getGroqRateLimitGate, GroqRateLimitGate, parseRateLimitDuration } from "../provider-rate-limit";

const input: AiProviderInput = { systemPrompt: "Synthetic rules only", message: "Synthetic question", domain: "knowledge", intent: "DATA_QUERY", allowedDomainLabels: [], maxOutputTokens: 450 };
const answer = { choices: [{ message: { role: "assistant", content: "Synthetic answer" }, finish_reason: "stop" }], usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 } };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const adapter = (tag: string, name: "groq" | "ollama" | "openrouter" = "groq") => createOpenAiCompatibleProvider(`synthetic-${tag}`, `synthetic-key-${tag}`, "https://example.test/chat", name, name);

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-18T00:00:00Z")); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("safe provider retry metadata", () => {
  it("parses numeric/HTTP-date retry headers and Groq unit durations without accepting arbitrary strings", () => {
    expect(parseRetryAfterMs("1.25")).toBe(1250);
    expect(parseRetryAfterMs(new Date(Date.now() + 3000).toUTCString())).toBe(3000);
    expect(parseRetryAfterMs("private data")).toBeUndefined();
    expect(parseRateLimitDuration("1m2.5s")).toBe(62500);
    expect(parseRateLimitDuration("100ms")).toBe(100);
    expect(parseRateLimitDuration("2h3m4s")).toBe(7384000);
    expect(parseRateLimitDuration("bad 2s")).toBeUndefined();
    expect(parseRateLimitDuration("-5s")).toBeUndefined();
  });
  it("retains only safe categories/delays and does not retry permanent or long quota errors", () => {
    let error: unknown;
    try { assertProviderPayload({ error: { code: "rate_limit_exceeded", message: "Request too large. private gsk_secret" } }, "Groq", 429, new Headers({ "retry-after": "5" })); } catch (caught) { error = caught; }
    expect(error).toMatchObject({ rateLimitKind: "request_too_large", retryAfterMs: 5000 });
    expect(JSON.stringify(error)).not.toContain("gsk_secret");
    expect(aiProviderRetryDelay(error)).toBeNull();
    expect(aiProviderRetryDelay(new AiProviderRequestError("Groq", 429, "limit"))).toBe(60_000);
    expect(aiProviderRetryDelay(new AiProviderRequestError("Groq", 429, "limit", { retryAfterMs: 61_000 }))).toBeNull();
    expect(aiProviderRetryDelay(new AiProviderRequestError("Groq", 429, "limit", { rateLimitKind: "quota" }))).toBeNull();
  });
});

describe("Groq adaptive pacing across rounds and requests", () => {
  it("uses low reasoning only for supported Groq GPT-OSS lightweight calls", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => json(answer));
    vi.stubGlobal("fetch", fetchMock);
    const classify = { name: "classify_request", description: "Synthetic classifier", parameters: { type: "object" as const, properties: {} } };
    for (const model of ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"]) {
      const ai = createOpenAiCompatibleProvider(model, "synthetic-config-test", "https://example.test/chat", "Groq", "groq");
      await ai.generate({ ...input, tools: [classify], requiredToolName: classify.name, maxOutputTokens: 900 });
      const body = JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body));
      expect(body.max_completion_tokens).toBe(900);
      expect(body.reasoning_effort).toBe(model.includes("gpt-oss") ? "low" : undefined);
      await ai.generate(input);
      expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body)).reasoning_effort).toBeUndefined();
    }
  });
  it("reserves history, schemas and output without treating an estimate as actual usage", () => {
    const small = estimateProviderTokenReservation({ messages: [{ content: "test" }], max_completion_tokens: 100 });
    expect(estimateProviderTokenReservation({ messages: [{ content: "test".repeat(100) }], tools: [{ description: "schema".repeat(100) }], max_completion_tokens: 200 })).toBeGreaterThan(small);
    expect(getGroqRateLimitGate("synthetic", "model")).toBe(getGroqRateLimitGate("synthetic", "model"));
    expect(getGroqRateLimitGate("other", "model")).not.toBe(getGroqRateLimitGate("synthetic", "model"));
  });
  it("paces separate adapters with the same key/model using learned token headers", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json(answer, 200, {
      "x-ratelimit-limit-tokens": "8000", "x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "8s",
    })).mockResolvedValue(json(answer));
    vi.stubGlobal("fetch", fetchMock);
    await adapter("shared").generate(input);
    const reservation = estimateProviderTokenReservation(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)));
    const onWait = vi.fn();
    const next = adapter("shared").generate({ ...input, onRateLimitWait: onWait });
    await vi.advanceTimersByTimeAsync(0);
    expect(onWait).toHaveBeenCalledWith(reservation);
    await vi.advanceTimersByTimeAsync(reservation - 1);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect((await next).text).toBe("Synthetic answer");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("honors retry-after rather than replaying a 429 after 800ms", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ error: { code: "rate_limit_exceeded", message: "Tokens per minute" } }, 429, { "retry-after": "3" })).mockResolvedValue(json(answer));
    vi.stubGlobal("fetch", fetchMock);
    const operation = adapter("retry").generate(input);
    await vi.advanceTimersByTimeAsync(2999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect((await operation).text).toBe("Synthetic answer");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("does not retry an oversized request or leave smaller requests blocked by it", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ error: { code: "rate_limit_exceeded", message: "Request too large" } }, 429)).mockResolvedValue(json(answer));
    vi.stubGlobal("fetch", fetchMock);
    const ai = adapter("oversized");
    await expect(ai.generate(input)).rejects.toMatchObject({ rateLimitKind: "request_too_large" });
    expect((await ai.generate(input)).text).toBe("Synthetic answer");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("stops after a second 429 rather than repeatedly calling the provider", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => json({ error: { code: "rate_limit_exceeded", message: "TPM" } }, 429, { "retry-after": "1" }));
    vi.stubGlobal("fetch", fetchMock);
    const operation = adapter("twice").generate(input);
    const rejected = expect(operation).rejects.toMatchObject({ upstreamStatus: 429 });
    await vi.advanceTimersByTimeAsync(1000); await rejected;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("cancels during retry-after without sending the retry", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ error: { code: "rate_limit_exceeded" } }, 429, { "retry-after": "5" }));
    vi.stubGlobal("fetch", fetchMock);
    const cancellation = new AbortController();
    const operation = adapter("cancel-retry").generate({ ...input, signal: cancellation.signal });
    const rejected = expect(operation).rejects.toMatchObject({ code: "AI_CANCELLED" });
    await vi.advanceTimersByTimeAsync(1000); cancellation.abort(); await rejected;
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("learns headers on tool calls and paces continuation without replaying a tool", async () => {
    const tool = { name: "synthetic_lookup", description: "Synthetic lookup", parameters: { type: "object" as const, properties: {} } };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ choices: [{ message: { role: "assistant", content: null,
      tool_calls: [{ id: "synthetic-call", type: "function", function: { name: tool.name, arguments: "{}" } }] } }] }, 200, {
      "x-ratelimit-limit-tokens": "8000", "x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "8s",
    })).mockResolvedValue(json(answer));
    vi.stubGlobal("fetch", fetchMock);
    const ai = adapter("continue");
    const first = await ai.generate({ ...input, tools: [tool], requiredToolName: tool.name });
    const onWait = vi.fn();
    const next = ai.continueWithFunctionResults({ ...input, tools: [tool], onRateLimitWait: onWait }, first.continuationState,
      [{ name: tool.name, response: { synthetic: true } }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(onWait).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(onWait.mock.calls[0][0]);
    expect((await next).text).toBe("Synthetic answer");
    const body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(body.messages.filter((message: { role: string }) => message.role === "tool")).toHaveLength(1);
    expect(body.messages.find((message: { role: string }) => message.role === "tool").tool_call_id).toBe("synthetic-call");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("preserves retry-after for streaming errors and never replays already emitted text", async () => {
    const sse = (chunks: unknown[]) => new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""),
      { headers: { "content-type": "text/event-stream", "retry-after": "2" } });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(sse([{ error: { code: 429, message: "TPM" } }]))
      .mockResolvedValueOnce(json(answer)).mockResolvedValueOnce(sse([
        { choices: [{ delta: { content: "Partial" } }] }, { error: { code: 429, message: "TPM" } },
      ]));
    vi.stubGlobal("fetch", fetchMock);
    const first = adapter("stream-retry").generate({ ...input, onTextDelta: vi.fn() });
    await vi.advanceTimersByTimeAsync(1999); expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1); expect((await first).text).toBe("Synthetic answer");
    const delta = vi.fn();
    await expect(adapter("partial-stream").generate({ ...input, onTextDelta: delta })).rejects.toMatchObject({ upstreamStatus: 429, retryAfterMs: 2000 });
    expect(delta).toHaveBeenCalledExactlyOnceWith("Partial");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("caps retries and reports long daily limits without blocking a request for hours", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ error: { code: "rate_limit_exceeded", message: "Rate limited" } }, 429, { "retry-after": "120" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(adapter("long").generate(input)).rejects.toMatchObject({ retryAfterMs: 120_000 });
    expect(fetchMock).toHaveBeenCalledOnce();
    const gate = new GroqRateLimitGate();
    gate.observe(json(answer, 200, { "x-ratelimit-remaining-requests": "0", "x-ratelimit-reset-requests": "2h" }));
    const execute = vi.fn();
    await expect(gate.run(100, undefined, undefined, execute)).rejects.toMatchObject({ rateLimitKind: "quota" });
    expect(execute).not.toHaveBeenCalled();
  });
  it("cancels during token waiting without sending a request", async () => {
    const gate = new GroqRateLimitGate();
    gate.observe(json(answer, 200, { "x-ratelimit-limit-tokens": "1000", "x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "10s" }));
    const cancellation = new AbortController(); const execute = vi.fn();
    const waiting = gate.run(500, cancellation.signal, undefined, execute);
    const rejected = expect(waiting).rejects.toMatchObject({ code: "AI_CANCELLED" });
    await vi.advanceTimersByTimeAsync(0); cancellation.abort(); await rejected;
    expect(execute).not.toHaveBeenCalled();
  });
  it("does not let cancellation of a queued waiter release another active request's lock", async () => {
    const gate = new GroqRateLimitGate();
    let finish!: () => void;
    const first = gate.run(1, undefined, undefined, () => new Promise<void>((resolve) => { finish = resolve; }));
    await vi.advanceTimersByTimeAsync(0);
    const cancellation = new AbortController();
    const middle = gate.run(1, cancellation.signal, undefined, vi.fn());
    const rejected = expect(middle).rejects.toMatchObject({ code: "AI_CANCELLED" });
    cancellation.abort(); await rejected;
    const last = vi.fn(async () => "done"); const third = gate.run(1, undefined, undefined, last);
    await vi.advanceTimersByTimeAsync(0);
    expect(last).not.toHaveBeenCalled();
    finish(); await first;
    expect(await third).toBe("done");
  });
  it("does not impose Groq's pacing or configuration on Ollama and OpenRouter", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => json(answer, 200, { "x-ratelimit-limit-tokens": "8000", "x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "1h" }));
    vi.stubGlobal("fetch", fetchMock);
    for (const name of ["ollama", "openrouter"] as const) {
      const ai = adapter(`unpaced-${name}`, name);
      await ai.generate(input); await ai.generate(input);
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
