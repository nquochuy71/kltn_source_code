import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGeminiProvider, type AiProviderInput } from "../provider";
import { AiProviderRequestError, assertProviderPayload } from "../provider-error";
import { estimateGeminiInputTokens, GeminiRateLimitGate, getGeminiRateLimitGate } from "../gemini-rate-limit";

const input: AiProviderInput = { systemPrompt: "Synthetic rules", message: "Synthetic question", domain: "knowledge", intent: "DATA_QUERY", allowedDomainLabels: [] };
const answer = { candidates: [{ content: { role: "model", parts: [{ text: "Synthetic answer" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 10, totalTokenCount: 35 } };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const adapter = (id: string) => createGeminiProvider(`gemini-synthetic-${id}`, `synthetic-key-${id}`);
function limited(id = "GenerateContentInputTokensPerModelPerMinute-FreeTier", value?: string, delay = "2s") {
  return { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded; check plan and billing details. PRIVATE_KEY", details: [
    { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: id,
      quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_input_token_count", quotaValue: value,
      subject: "private-project", quotaDimensions: { project: "private-project" } }] },
    { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: delay },
  ] } };
}
function error(payload: unknown, headers?: Headers): AiProviderRequestError {
  try { assertProviderPayload(payload, "Gemini", 429, headers); } catch (failure) { return failure as AiProviderRequestError; }
  throw new Error("Expected a provider error");
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-18T00:00:00Z")); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("safe Google RPC quota metadata", () => {
  it("reads minute quota without a value and does not mistake generic billing guidance for exhausted daily quota", () => {
    const failure = error(limited());
    expect(failure).toMatchObject({ rateLimitKind: "tokens", retryAfterMs: 2000 });
    expect(failure.quotaLimits).toBeUndefined();
    expect(JSON.stringify(failure)).not.toContain("PRIVATE_KEY");
    expect(JSON.stringify(failure)).not.toContain("private-project");
  });
  it("retains only numeric learned limits and honors the longer header/RPC delay", () => {
    const failure = error(limited(undefined, "1234", "2.125s"), new Headers({ "retry-after": "4" }));
    expect(failure.retryAfterMs).toBe(4000);
    expect(failure.quotaLimits).toEqual([{ unit: "tokens", windowMs: 60_000, limit: 1234 }]);
    expect(error(limited(undefined, undefined, "2.125000001s")).retryAfterMs).toBe(2126);
  });
  it("distinguishes daily and unavailable quota, even when RetryInfo suggests a short delay", () => {
    const daily = error(limited("GenerateRequestsPerDayPerProjectPerModel-FreeTier", "20"));
    expect(daily).toMatchObject({ rateLimitKind: "quota", quotaUnavailable: false });
    expect(daily.quotaLimits).toEqual([{ unit: "requests", windowMs: 86_400_000, limit: 20 }]);
    expect(daily.userMessage).toContain("quota ngày");
    const unavailable = error(limited(undefined, "0"));
    expect(unavailable).toMatchObject({ rateLimitKind: "quota", quotaUnavailable: true });
    expect(unavailable.userMessage).toContain("chưa cấp quota");
  });
  it("retains the observed 20-requests/day diagnosis without confusing a token metric or hiding Google's long retry hint", () => {
    // The violation ID defines this limit; the synthetic metric deliberately
    // contains 'token' to protect against guessing the unit from joined text.
    const failure = error(limited("GenerateRequestsPerDayPerProjectPerModel-FreeTier", "20", "41535s"));
    expect(failure).toMatchObject({ upstreamStatus: 429, errorOrigin: "upstream", rateLimitKind: "quota",
      quotaUnavailable: false, retryAfterMs: 41_535_000,
      quotaLimits: [{ unit: "requests", windowMs: 86_400_000, limit: 20 }],
    });
    expect(JSON.stringify(failure)).not.toContain("PRIVATE_KEY");
    expect(JSON.stringify(failure)).not.toContain("private-project");
  });
  it("ignores invalid or unrelated RPC details rather than trusting arbitrary retry instructions", () => {
    expect(error({ error: { code: 429, details: [{ "@type": "invented", retryDelay: "1s" }] } }).retryAfterMs).toBeUndefined();
    expect(error(limited(undefined, "NaN", "-2s")).retryAfterMs).toBeUndefined();
    expect(error(limited(undefined, "NaN")).quotaLimits).toBeUndefined();
  });
});

describe("Gemini HTTP pacing and retry (mocked, no cloud calls)", () => {
  it("waits for RetryInfo, not an immediate retry, and preserves the selected model/key", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json(limited(), 429)).mockResolvedValue(json(answer));
    vi.stubGlobal("fetch", fetchMock);
    const onRateLimitWait = vi.fn();
    const operation = adapter("rpc-delay").generate({ ...input, onRateLimitWait });
    await vi.advanceTimersByTimeAsync(1999); expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1); expect((await operation).text).toBe("Synthetic answer");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onRateLimitWait).toHaveBeenCalledWith(2000);
    expect(fetchMock.mock.calls[0][0]).toBe(fetchMock.mock.calls[1][0]);
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual(fetchMock.mock.calls[1][1]?.headers);
  });
  it("backs off once for an upstream 503 but never retries a 400/401/403/404", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ error: { code: 503 } }, 503)).mockResolvedValue(json(answer));
    vi.stubGlobal("fetch", fetchMock);
    const transient = adapter("503").generate(input);
    await vi.advanceTimersByTimeAsync(799); expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1); expect((await transient).text).toBe("Synthetic answer");
    for (const status of [400, 401, 403, 404]) {
      fetchMock.mockClear().mockResolvedValueOnce(json({ error: { code: status } }, status));
      await expect(adapter(`permanent-http-${status}`).generate(input)).rejects.toMatchObject({ upstreamStatus: status });
      expect(fetchMock).toHaveBeenCalledOnce();
    }
  });
  it.each([
    limited("GenerateRequestsPerDayPerProjectPerModel-FreeTier", "20"),
    limited(undefined, "0"), limited(undefined, undefined, "61s"),
  ])("does not retry a permanent or too-long quota response", async (payload) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(payload, 429)); vi.stubGlobal("fetch", fetchMock);
    await expect(adapter(`permanent-${JSON.stringify(payload)}`).generate(input)).rejects.toMatchObject({ upstreamStatus: 429 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("stops after one HTTP retry while leaving knowledge search round count unchanged", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => json(limited(undefined, undefined, "1s"), 429)); vi.stubGlobal("fetch", fetchMock);
    const operation = adapter("twice").generate(input);
    const rejected = expect(operation).rejects.toMatchObject({ upstreamStatus: 429 });
    await vi.advanceTimersByTimeAsync(1000); await rejected;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("cancels during cooldown without sending a retry", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(limited(), 429)); vi.stubGlobal("fetch", fetchMock);
    const cancellation = new AbortController();
    const operation = adapter("cancel").generate({ ...input, signal: cancellation.signal });
    const rejected = expect(operation).rejects.toMatchObject({ code: "AI_CANCELLED" });
    await vi.advanceTimersByTimeAsync(500); cancellation.abort(); await rejected;
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("uses shared cooldown across adapters with the same key/model", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json(limited(undefined, undefined, "3s"), 429)).mockResolvedValue(json(answer)); vi.stubGlobal("fetch", fetchMock);
    const cancellation = new AbortController();
    const first = adapter("shared").generate({ ...input, signal: cancellation.signal });
    const rejected = expect(first).rejects.toMatchObject({ code: "AI_CANCELLED" });
    await vi.advanceTimersByTimeAsync(1000); cancellation.abort(); await rejected;
    const onRateLimitWait = vi.fn(); const second = adapter("shared").generate({ ...input, onRateLimitWait });
    await vi.advanceTimersByTimeAsync(1999); expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1); expect((await second).text).toBe("Synthetic answer");
    expect(onRateLimitWait).toHaveBeenCalledWith(2000);
  });
  it("retries a continuation's HTTP request without replaying or duplicating the function result", async () => {
    const tool = { name: "synthetic_lookup", description: "Lookup synthetic data", parameters: { type: "object" as const, properties: {} } };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ candidates: [{ content: { role: "model", parts: [
      { functionCall: { name: tool.name, args: {}, id: "call-one" }, thoughtSignature: "synthetic-signature" },
    ] } }] })).mockResolvedValueOnce(json(limited(), 429)).mockResolvedValue(json(answer)); vi.stubGlobal("fetch", fetchMock);
    const ai = adapter("continuation"); const first = await ai.generate({ ...input, tools: [tool], requiredToolName: tool.name });
    const next = ai.continueWithFunctionResults({ ...input, tools: [tool] }, first.continuationState, [{ name: tool.name, response: { synthetic: true } }]);
    await vi.advanceTimersByTimeAsync(2000); expect((await next).text).toBe("Synthetic answer");
    const body = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
    expect(body.contents.flatMap((item: { parts: unknown[] }) => item.parts).filter((item: { functionResponse?: unknown }) => item.functionResponse)).toHaveLength(1);
    expect(body.contents.at(-1).parts[0].functionResponse.id).toBe("call-one");
    expect(body.contents.at(-2).parts[0].thoughtSignature).toBe("synthetic-signature");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("never retries a stream after visible text was emitted", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response([
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "Partial answer" }] } }] })}\n\n`,
      `data: ${JSON.stringify(limited())}\n\n`,
    ].join(""), { headers: { "content-type": "text/event-stream" } })); vi.stubGlobal("fetch", fetchMock);
    const onTextDelta = vi.fn();
    await expect(adapter("partial").generate({ ...input, onTextDelta })).rejects.toMatchObject({ upstreamStatus: 429, retryAfterMs: 2000 });
    expect(onTextDelta).toHaveBeenCalledExactlyOnceWith("Partial answer"); expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("respects JSON quota errors from the streaming endpoint before emitting any text", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json(limited(), 429)).mockResolvedValue(json(answer)); vi.stubGlobal("fetch", fetchMock);
    const onTextDelta = vi.fn(); const operation = adapter("stream-json").generate({ ...input, onTextDelta });
    await vi.advanceTimersByTimeAsync(2000); await operation;
    expect(onTextDelta).toHaveBeenCalledExactlyOnceWith("Synthetic answer");
  });
});

describe("learned Gemini limits and queue safety", () => {
  it("estimates native input and schemas, not completion tokens or a fabricated universal TPM", () => {
    const body = { system_instruction: "rules", contents: [{ text: "input" }], tools: [{ description: "schema" }] };
    expect(estimateGeminiInputTokens({ ...body, generation_config: { max_output_tokens: 5000 } })).toBe(estimateGeminiInputTokens(body));
    expect(estimateGeminiInputTokens({ ...body, contents: [{ text: "input".repeat(100) }] })).toBeGreaterThan(estimateGeminiInputTokens(body));
    expect(getGeminiRateLimitGate("synthetic", "one")).toBe(getGeminiRateLimitGate("synthetic", "one"));
    expect(getGeminiRateLimitGate("synthetic", "two")).not.toBe(getGeminiRateLimitGate("synthetic", "one"));
  });
  it("learns RPM from a real error and paces future requests in that process", async () => {
    const gate = new GeminiRateLimitGate();
    await gate.run(1, undefined, undefined, async () => "first");
    await expect(gate.run(1, undefined, undefined, async () => { throw new AiProviderRequestError("Gemini", 429, 429, {
      retryAfterMs: 1000, rateLimitKind: "requests", quotaLimits: [{ unit: "requests", windowMs: 60_000, limit: 2 }],
    }); })).rejects.toMatchObject({ upstreamStatus: 429 });
    const execute = vi.fn(async () => "later"); const onWait = vi.fn();
    const next = gate.run(1, undefined, onWait, execute);
    await vi.advanceTimersByTimeAsync(59_999); expect(execute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1); expect(await next).toBe("later"); expect(onWait).toHaveBeenCalledWith(60_000);
  });
  it("uses actual input usage when available for learned token pacing", async () => {
    const gate = new GeminiRateLimitGate();
    await gate.run(1000, undefined, undefined, async () => { gate.observeUsage(10); });
    await expect(gate.run(1, undefined, undefined, async () => { throw new AiProviderRequestError("Gemini", 429, 429, {
      retryAfterMs: 1000, rateLimitKind: "tokens", quotaLimits: [{ unit: "tokens", windowMs: 60_000, limit: 100 }],
    }); })).rejects.toMatchObject({ upstreamStatus: 429 });
    const execute = vi.fn(async () => "done"); const next = gate.run(20, undefined, undefined, execute);
    await vi.advanceTimersByTimeAsync(1000); expect(await next).toBe("done");
  });
  it("does not let a cancelled queued waiter release an active predecessor", async () => {
    const gate = new GeminiRateLimitGate(); let finish!: () => void;
    const first = gate.run(1, undefined, undefined, () => new Promise<void>((resolve) => { finish = resolve; }));
    await vi.advanceTimersByTimeAsync(0);
    const cancellation = new AbortController(); const middle = gate.run(1, cancellation.signal, undefined, vi.fn());
    const rejected = expect(middle).rejects.toMatchObject({ code: "AI_CANCELLED" }); cancellation.abort(); await rejected;
    const last = vi.fn(async () => "done"); const third = gate.run(1, undefined, undefined, last);
    await vi.advanceTimersByTimeAsync(0); expect(last).not.toHaveBeenCalled(); finish(); await first;
    expect(await third).toBe("done");
  });
});

describe("observed Gemini hard-quota cooldown", () => {
  const quota = (retryAfterMs?: number) => new AiProviderRequestError("Gemini", 429, 429, {
    rateLimitKind: "quota", quotaUnavailable: false, retryAfterMs,
    quotaLimits: [{ unit: "requests", windowMs: 86_400_000, limit: 20 }],
  });

  it("shares a real daily retry hint across adapters without sending another cloud request", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(
      limited("GenerateRequestsPerDayPerProjectPerModel-FreeTier", "20", "120s"), 429,
    ));
    vi.stubGlobal("fetch", fetchMock);
    await expect(adapter("daily-shared-hint").generate(input)).rejects.toMatchObject({
      rateLimitKind: "quota", retryAfterMs: 120_000,
    });
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(adapter("daily-shared-hint").generate(input)).rejects.toMatchObject({
      rateLimitKind: "quota", quotaUnavailable: false, retryAfterMs: 105_000, errorOrigin: "cooldown",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("rejects already queued requests when their predecessor receives a hard-quota hint", async () => {
    const gate = new GeminiRateLimitGate();
    let rejectFirst!: (error: unknown) => void;
    const first = gate.run(1, undefined, undefined, () => new Promise<void>((_resolve, reject) => { rejectFirst = reject; }));
    const firstRejected = expect(first).rejects.toMatchObject({ rateLimitKind: "quota" });
    await vi.advanceTimersByTimeAsync(0);
    const execute = vi.fn(async () => "must not execute");
    const queued = gate.run(1, undefined, undefined, execute);
    const queuedRejected = expect(queued).rejects.toMatchObject({ errorOrigin: "cooldown", retryAfterMs: 120_000 });
    rejectFirst(quota(120_000));
    await firstRejected;
    await queuedRejected;
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([undefined, 0, -1, NaN, Infinity])("does not invent a hard-quota reset for retry hint %s", async (hint) => {
    const gate = new GeminiRateLimitGate();
    await expect(gate.run(1, undefined, undefined, async () => { throw quota(hint); }))
      .rejects.toMatchObject({ rateLimitKind: "quota" });
    const execute = vi.fn(async () => "new live result");
    expect(await gate.run(1, undefined, undefined, execute)).toBe("new live result");
    expect(execute).toHaveBeenCalledOnce();
  });

  it("clears an elapsed upstream deadline rather than creating an indefinite quota lock", async () => {
    const gate = new GeminiRateLimitGate();
    await expect(gate.run(1, undefined, undefined, async () => { throw quota(2000); }))
      .rejects.toMatchObject({ rateLimitKind: "quota" });
    await vi.advanceTimersByTimeAsync(1000);
    const execute = vi.fn(async () => "after expiry");
    await expect(gate.run(1, undefined, undefined, execute)).rejects.toMatchObject({ retryAfterMs: 1000, errorOrigin: "cooldown" });
    expect(execute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await gate.run(1, undefined, undefined, execute)).toBe("after expiry");
  });

  it("preserves safe observed quota limits in local cooldown errors", async () => {
    const gate = new GeminiRateLimitGate();
    await expect(gate.run(1, undefined, undefined, async () => { throw quota(120_000); }))
      .rejects.toMatchObject({ rateLimitKind: "quota" });
    await expect(gate.run(1, undefined, undefined, vi.fn())).rejects.toMatchObject({
      upstreamStatus: 429, upstreamCode: 429, quotaUnavailable: false,
      quotaLimits: [{ unit: "requests", windowMs: 86_400_000, limit: 20 }], errorOrigin: "cooldown",
    });
  });

  it("allows an explicit recheck and clears the remembered hard quota only after success", async () => {
    const gate = new GeminiRateLimitGate();
    await expect(gate.run(1, undefined, undefined, async () => { throw quota(120_000); }))
      .rejects.toMatchObject({ rateLimitKind: "quota" });
    const check = vi.fn(async () => "quota increased externally");
    expect(await gate.run(1, undefined, undefined, check, { recheckQuota: true })).toBe("quota increased externally");
    const next = vi.fn(async () => "ordinary request");
    expect(await gate.run(1, undefined, undefined, next)).toBe("ordinary request");
    expect(check).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledOnce();
  });

  it("uses a failed explicit recheck's new actual hint, without extending a later no-hint failure", async () => {
    const gate = new GeminiRateLimitGate();
    await expect(gate.run(1, undefined, undefined, async () => { throw quota(120_000); }))
      .rejects.toMatchObject({ rateLimitKind: "quota" });
    await vi.advanceTimersByTimeAsync(1000);
    await expect(gate.run(1, undefined, undefined, async () => { throw quota(30_000); }, { recheckQuota: true }))
      .rejects.toMatchObject({ retryAfterMs: 30_000 });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(gate.run(1, undefined, undefined, async () => { throw quota(); }, { recheckQuota: true }))
      .rejects.toMatchObject({ rateLimitKind: "quota" });
    await expect(gate.run(1, undefined, undefined, vi.fn())).rejects.toMatchObject({
      retryAfterMs: 25_000, errorOrigin: "cooldown",
    });
  });

  it("does not let a forced quota probe bypass learned minute limits", async () => {
    const gate = new GeminiRateLimitGate();
    await expect(gate.run(1, undefined, undefined, async () => { throw new AiProviderRequestError("Gemini", 429, 429, {
      rateLimitKind: "requests", retryAfterMs: 1000, quotaLimits: [{ unit: "requests", windowMs: 60_000, limit: 2 }],
    }); })).rejects.toMatchObject({ rateLimitKind: "requests" });
    const hardFailure = gate.run(1, undefined, undefined, async () => { throw quota(120_000); });
    const hardRejected = expect(hardFailure).rejects.toMatchObject({ rateLimitKind: "quota" });
    await vi.advanceTimersByTimeAsync(1000);
    await hardRejected;

    const execute = vi.fn(async () => "explicit check after minute pacing");
    const onWait = vi.fn();
    const check = gate.run(1, undefined, onWait, execute, { recheckQuota: true });
    await vi.advanceTimersByTimeAsync(58_999);
    expect(execute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await check).toBe("explicit check after minute pacing");
    expect(onWait).toHaveBeenCalledWith(59_000);
  });

  it("honors cancellation before a cached rejection and during a minute-paced explicit recheck", async () => {
    const gate = new GeminiRateLimitGate();
    await expect(gate.run(1, undefined, undefined, async () => { throw quota(120_000); }))
      .rejects.toMatchObject({ rateLimitKind: "quota" });
    const alreadyCancelled = new AbortController();
    alreadyCancelled.abort();
    await expect(gate.run(1, alreadyCancelled.signal, undefined, vi.fn()))
      .rejects.toMatchObject({ code: "AI_CANCELLED" });

    // The explicit probe bypasses only hard quota and still enters the normal
    // cancellable minute cooldown path when Google reports a minute limit.
    await expect(gate.run(1, undefined, undefined, async () => { throw new AiProviderRequestError("Gemini", 429, 429, {
      rateLimitKind: "requests", retryAfterMs: 2000,
    }); }, { recheckQuota: true })).rejects.toMatchObject({ rateLimitKind: "requests" });
    const cancellation = new AbortController();
    const execute = vi.fn(async () => "must not run");
    const check = gate.run(1, cancellation.signal, undefined, execute, { recheckQuota: true });
    const rejected = expect(check).rejects.toMatchObject({ code: "AI_CANCELLED" });
    await vi.advanceTimersByTimeAsync(1000);
    cancellation.abort();
    await rejected;
    expect(execute).not.toHaveBeenCalled();
    await expect(gate.run(1, undefined, undefined, execute)).rejects.toMatchObject({ rateLimitKind: "quota", errorOrigin: "cooldown" });
  });
});
