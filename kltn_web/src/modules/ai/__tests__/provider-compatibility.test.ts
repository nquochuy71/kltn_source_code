import { afterEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({
  getAiProviderSettings: vi.fn(),
  getAiProviderSecret: vi.fn(),
}));
vi.mock("../settings", () => settings);

import {
  createGeminiProvider,
  createOpenAiCompatibleProvider,
  foundationAiProvider,
  getConfiguredAiProvider,
  testConfiguredAiProvider,
  type AiProviderInput,
} from "../provider";

const adapters = ["openai", "groq", "ollama", "openrouter", "gemini"] as const;
const input: AiProviderInput = {
  systemPrompt: "Only summarize the supplied synthetic document.",
  message: "Synthetic file: Invoice workflow. Draft, confirm, collect payment.",
  domain: "knowledge", intent: "DOCUMENT_SUMMARY", allowedDomainLabels: [], maxOutputTokens: 450,
};
const tool = {
  name: "classify_request", description: "Classify a user request, never authorize access.",
  parameters: { type: "object" as const, properties: { scope: { type: "string" as const } }, required: ["scope"] },
};
const dashboardTool = { ...tool, name: "manage_dynamic_dashboard" };
const dashboardInput: AiProviderInput = {
  ...input, intent: "DATA_QUERY", maxOutputTokens: undefined,
  tools: [dashboardTool], requiredToolName: dashboardTool.name,
};
const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), {
  status, headers: { "content-type": "application/json" },
});
const sse = (payload: unknown) => new Response(`data: ${JSON.stringify(payload)}\n\ndata: [DONE]\n\n`, {
  headers: { "content-type": "text/event-stream" },
});
function provider(name: typeof adapters[number], parameters?: ReadonlySet<string>) {
  if (name === "gemini") return createGeminiProvider("gemini-2.5-flash", "synthetic-key");
  return createOpenAiCompatibleProvider(name === "openai" ? "gpt-5.6-luna" : "synthetic-model",
    "synthetic-key", "https://example.test/completions", name, name, undefined, parameters);
}
const answerPayload = (name: typeof adapters[number]) => name === "gemini"
  ? { candidates: [{ content: { role: "model", parts: [{ text: "Bản tóm tắt giả lập." }] }, finishReason: "STOP" }] }
  : { choices: [{ message: { role: "assistant", content: "Bản tóm tắt giả lập." }, finish_reason: "stop" }] };
const requestBody = (mock: ReturnType<typeof vi.fn<typeof fetch>>, index = 0) =>
  JSON.parse(String(mock.mock.calls[index][1]?.body)) as Record<string, unknown>;

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); vi.useRealTimers(); });

describe("all provider document and cancellation wire contracts (mocked; no cloud calls)", () => {
  it.each(adapters)("uses the bounded, text-only document request for %s", async (name) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(answerPayload(name)));
    vi.stubGlobal("fetch", fetchMock);
    const result = await provider(name).generate(input);
    const body = requestBody(fetchMock);
    if (name === "gemini") {
      expect(body.generation_config).toMatchObject({ max_output_tokens: 450, thinking_config: { thinking_budget: 0 } });
    } else if (name === "openai" || name === "groq") {
      expect(body.max_completion_tokens).toBe(450);
      expect(body.max_tokens).toBeUndefined();
    } else expect(body.max_tokens).toBe(450);
    if (name === "openai") {
      expect(body.reasoning_effort).toBe("none");
      expect(body.temperature).toBeUndefined();
      expect(body.store).toBe(false);
    }
    expect(body.tools).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("base64");
    expect(result.text).toBe("Bản tóm tắt giả lập.");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(adapters)("honors cancellation for %s without a retry or extra send", async (name) => {
    const cancellation = new AbortController();
    let upstreamSignal: AbortSignal | null | undefined;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_url, options) => {
      upstreamSignal = options?.signal;
      return new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const operation = provider(name).generate({ ...input, signal: cancellation.signal });
    const rejected = expect(operation).rejects.toMatchObject({ code: "AI_CANCELLED" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    cancellation.abort();
    await rejected;
    expect(upstreamSignal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(adapters)("streams %s text and usage without exposing reasoning", async (name) => {
    const payload = name === "gemini" ? {
      candidates: [{ content: { role: "model", parts: [
        { thought: true, text: "private reasoning" }, { text: "Bản tóm tắt giả lập." },
      ] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7, totalTokenCount: 18 },
    } : {
      choices: [{ delta: { content: "Bản tóm tắt giả lập.", reasoning: "private reasoning" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
    };
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(sse(payload)));
    const onTextDelta = vi.fn();
    const result = await provider(name).generate({ ...input, onTextDelta });
    expect(result.text).toBe("Bản tóm tắt giả lập.");
    expect(result.usage.totalTokens).toBe(18);
    expect(onTextDelta).toHaveBeenCalledExactlyOnceWith("Bản tóm tắt giả lập.");
  });

  it.each(adapters)("rejects an output-token cutoff for %s instead of accepting a partial summary", async (name) => {
    const payload = name === "gemini"
      ? { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "Một phần chưa đủ" }] } }] }
      : { choices: [{ finish_reason: "length", message: { content: "Một phần chưa đủ" } }] };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(payload));
    vi.stubGlobal("fetch", fetchMock);
    await expect(provider(name).generate(input)).rejects.toMatchObject({ code: "AI_PROVIDER_OUTPUT_LIMIT" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(adapters)("recognizes an SSE token cutoff for %s", async (name) => {
    const payload = name === "gemini"
      ? { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ thought: true, text: "private thought" }] } }] }
      : { choices: [{ finish_reason: "length", delta: {} }] };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sse(payload));
    const onTextDelta = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(provider(name).generate({ ...input, onTextDelta })).rejects.toMatchObject({ code: "AI_PROVIDER_OUTPUT_LIMIT" });
    expect(onTextDelta).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(adapters)("does not retry or change model on a %s 404", async (name) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ error: { code: 404, message: "private provider details" } }, 404));
    vi.stubGlobal("fetch", fetchMock);
    await expect(provider(name).generate(input)).rejects.toMatchObject({ code: "AI_PROVIDER_ERROR", upstreamStatus: 404 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not claim that Foundation is a generative model", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    expect(foundationAiProvider.supportsFunctionCalling).toBe(false);
    const result = await foundationAiProvider.generate({ ...input, intent: "CAPABILITIES" });
    expect(result.usage.totalTokens).toBe(0);
    expect(result.functionCalls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    const controller = new AbortController(); controller.abort();
    await expect(foundationAiProvider.generate({ ...input, signal: controller.signal })).rejects.toMatchObject({ code: "AI_CANCELLED" });
  });

  it.each(["gpt-4o-mini", "gpt-5.6-luna", "o3-mini"])("uses OpenAI completion-token syntax for %s", async (model) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(answerPayload("openai")));
    vi.stubGlobal("fetch", fetchMock);
    const adapter = createOpenAiCompatibleProvider(model, "synthetic-key", "https://example.test/completions", "OpenAI", "openai");
    await adapter.generate(input);
    const body = requestBody(fetchMock);
    expect(body.max_completion_tokens).toBe(450);
    expect(body.max_tokens).toBeUndefined();
    expect(body.temperature).toBe(model === "gpt-4o-mini" ? 0.3 : undefined);
    expect(body.reasoning_effort).toBe(model === "gpt-5.6-luna" ? "none" : undefined);
  });

  it.each(["openai", "groq", "ollama", "openrouter"] as const)("keeps required-tool state and output bounds on a %s continuation", async (name) => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const adapter = provider(name, new Set(["tools", "tool_choice", "response_format", "temperature", "max_tokens"]));
    // Ollama classification uses its separate constrained JSON path; this test
    // exercises native tool continuation, not that classifier-specific branch.
    const queryTool = { ...tool, name: "query_records" };
    const firstInput: AiProviderInput = { ...input, tools: [queryTool], requiredToolName: "query_records", intent: "DATA_QUERY" };
    const firstBodyResponse = { choices: [{ message: { role: "assistant", tool_calls: [{
      id: "synthetic-call", type: "function", function: { name: "query_records", arguments: '{"resource":"invoice"}' },
    }] } }] };
    fetchMock.mockResolvedValueOnce(json(firstBodyResponse)).mockResolvedValueOnce(json(answerPayload(name)));
    const first = await adapter.generate(firstInput);
    const second = await adapter.continueWithFunctionResults(firstInput, first.continuationState,
      [{ name: "query_records", response: { count: 2 } }]);
    const body = requestBody(fetchMock, 1);
    expect((body.messages as Array<Record<string, unknown>>).at(-1)).toMatchObject({ role: "tool", tool_call_id: "synthetic-call" });
    expect(name === "openai" || name === "groq" ? body.max_completion_tokens : body.max_tokens).toBe(450);
    expect(second.text).toBe("Bản tóm tắt giả lập.");
    expect(first.continuationState.provider).toBe(name);
  });

  it("does not disable thinking on Gemini Pro or change a normal Gemini tool turn", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => json(answerPayload("gemini")));
    vi.stubGlobal("fetch", fetchMock);
    await createGeminiProvider("gemini-2.5-pro", "synthetic-key").generate(input);
    const queryTool = { ...tool, name: "query_records" };
    await createGeminiProvider("gemini-2.5-flash", "synthetic-key").generate({ ...input, intent: "DATA_QUERY", tools: [queryTool], requiredToolName: queryTool.name });
    expect((requestBody(fetchMock).generation_config as Record<string, unknown>).thinking_config).toBeUndefined();
    expect((requestBody(fetchMock, 1).generation_config as Record<string, unknown>).thinking_config).toBeUndefined();
  });

  it.each(["gemini", "openai"] as const)("bounds reasoning for the independent %s classifier, not business tools", async (name) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(answerPayload(name)));
    vi.stubGlobal("fetch", fetchMock);
    await provider(name).generate({ ...input, intent: "DATA_QUERY", maxOutputTokens: undefined, tools: [tool], requiredToolName: tool.name });
    const body = requestBody(fetchMock);
    if (name === "gemini") expect(body.generation_config).toMatchObject({ thinking_config: { thinking_budget: 0 } });
    else expect(body.reasoning_effort).toBe("none");
  });
});

describe("Gemini dashboard generation defaults", () => {
  const cutoff = { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{
    functionCall: { name: dashboardTool.name, args: { title: "Cấu hình đang dở" } },
  }] } }] };

  it.each(["gemini-3.5-flash", "gemini-2.5-flash"])("uses default token and thinking settings for %s and rejects partial arguments", async (model) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(sse(cutoff));
    vi.stubGlobal("fetch", fetchMock);
    const onTextDelta = vi.fn();
    const adapter = createGeminiProvider(model, "synthetic-dashboard-key");
    await expect(adapter.generate({ ...dashboardInput, onTextDelta })).rejects.toMatchObject({ code: "AI_PROVIDER_OUTPUT_LIMIT" });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onTextDelta).not.toHaveBeenCalled();
    expect(requestBody(fetchMock).generation_config).not.toHaveProperty("max_output_tokens");
    expect(requestBody(fetchMock).generation_config).not.toHaveProperty("thinking_config");
  });

  it("honors a caller-supplied output bound", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(answerPayload("gemini")));
    vi.stubGlobal("fetch", fetchMock);
    const adapter = createGeminiProvider("gemini-2.5-flash", "synthetic-dashboard-bound-key");
    await adapter.generate({ ...dashboardInput, maxOutputTokens: 4096 });
    expect(requestBody(fetchMock).generation_config).toMatchObject({ max_output_tokens: 4096 });
  });

  it("keeps model defaults and the signed call during a tool correction", async () => {
    const signedCall = { functionCall: { name: dashboardTool.name, args: { action: "create" } }, thoughtSignature: "signed-args" };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({
      candidates: [{ finishReason: "STOP", content: { role: "model", parts: [signedCall] } }],
    })).mockResolvedValueOnce(json(answerPayload("gemini")));
    vi.stubGlobal("fetch", fetchMock);
    const adapter = createGeminiProvider("gemini-3.5-flash", "synthetic-dashboard-correction-key");
    const first = await adapter.generate(dashboardInput);
    await adapter.continueWithFunctionResults(dashboardInput, first.continuationState, [
      { name: dashboardTool.name, response: { error: "Cần khai báo widget" } },
    ]);
    expect(requestBody(fetchMock, 1)).toMatchObject({
      toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [dashboardTool.name] } },
    });
    expect(requestBody(fetchMock, 1).generation_config).not.toHaveProperty("max_output_tokens");
    expect(requestBody(fetchMock, 1).generation_config).not.toHaveProperty("thinking_config");
    expect((requestBody(fetchMock, 1).contents as unknown[]).at(-2)).toEqual({ role: "model", parts: [signedCall] });
  });
});

describe("explicit Gemini connection quota recheck", () => {
  it("lets the authenticated settings check verify restored quota without bypassing cooldown in ordinary chat", async () => {
    const config = { provider: "GEMINI", model: "gemini-synthetic-manual-recheck", apiKey: "synthetic-manual-recheck" };
    settings.getAiProviderSecret.mockResolvedValue(config);
    const ok = { candidates: [{ content: { role: "model", parts: [{ text: "OK" }] }, finishReason: "STOP" }] };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ error: { code: 429, details: [
      { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "20" }] },
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "120s" },
    ] } }, 429)).mockImplementation(async () => json(ok));
    vi.stubGlobal("fetch", fetchMock);
    const ai = createGeminiProvider(config.model, config.apiKey);
    await expect(ai.generate(input)).rejects.toMatchObject({ errorOrigin: "upstream", rateLimitKind: "quota" });
    await expect(ai.generate(input)).rejects.toMatchObject({ errorOrigin: "cooldown" });
    expect(fetchMock).toHaveBeenCalledOnce();

    await testConfiguredAiProvider("GEMINI");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestBody(fetchMock, 1).tools).toBeUndefined();
    expect(requestBody(fetchMock, 1)).not.toHaveProperty("recheckProviderQuota");
    expect((await ai.generate(input)).text).toBe("OK");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(new Set(fetchMock.mock.calls.map(([url]) => String(url))).size).toBe(1);
  });
});

describe("OpenRouter model capability gating", () => {
  it("omits unsupported Inkling Free tool_choice and response_format, still validating the repair envelope", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ choices: [{ message: { content: "I will classify the request." } }] }))
      .mockResolvedValueOnce(json({ choices: [{ message: { content: '{"name":"classify_request","arguments":{"scope":"in_scope"}}' } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const adapter = createOpenAiCompatibleProvider("thinkingmachines/inkling-small:free", "synthetic-key",
      "https://example.test/completions", "OpenRouter", "openrouter", undefined,
      new Set(["tools", "max_tokens", "temperature", "reasoning"]));
    const result = await adapter.generate({ ...input, tools: [tool], requiredToolName: tool.name });
    expect(requestBody(fetchMock).tool_choice).toBeUndefined();
    expect(requestBody(fetchMock).provider).toEqual({ require_parameters: true });
    expect(requestBody(fetchMock).tools).toHaveLength(1);
    expect(requestBody(fetchMock, 1).response_format).toBeUndefined();
    expect(requestBody(fetchMock, 1).model).toBe("thinkingmachines/inkling-small:free");
    expect(result.functionCalls).toEqual([{ name: "classify_request", args: { scope: "in_scope" } }]);
  });

  it("keeps optional parameters omitted when public metadata is unavailable", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ choices: [{ message: { tool_calls: [{
      id: "call", function: { name: "classify_request", arguments: '{"scope":"unclear"}' },
    }] } }] }));
    vi.stubGlobal("fetch", fetchMock);
    await provider("openrouter").generate({ ...input, tools: [tool], requiredToolName: tool.name });
    expect(requestBody(fetchMock).tool_choice).toBeUndefined();
    expect(requestBody(fetchMock).temperature).toBeUndefined();
    expect(requestBody(fetchMock).provider).toEqual({ require_parameters: true });
  });

  it("rejects a known model without tools before any completion request", async () => {
    const fetchMock = vi.fn<typeof fetch>(); vi.stubGlobal("fetch", fetchMock);
    await expect(provider("openrouter", new Set(["max_tokens"])).generate({ ...input, tools: [tool], requiredToolName: tool.name }))
      .rejects.toMatchObject({ code: "AI_PROVIDER_TOOLS_UNSUPPORTED" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads public capabilities without keys/prompts, caches the catalog and keeps the configured model", async () => {
    settings.getAiProviderSettings.mockResolvedValue({ activeProvider: "OPENROUTER", enabledProviders: ["OPENROUTER"] });
    settings.getAiProviderSecret.mockResolvedValue({ provider: "OPENROUTER", model: "thinkingmachines/inkling-small:free", apiKey: "synthetic-key" });
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (url) => String(url).endsWith("/models")
      ? json({ data: [{ id: "thinkingmachines/inkling-small:free", supported_parameters: ["tools", "temperature", "max_tokens"] }] })
      : json({ choices: [{ message: { tool_calls: [{ id: "call", function: { name: "classify_request", arguments: '{"scope":"in_scope"}' } }] } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const first = await getConfiguredAiProvider("OPENROUTER");
    const second = await getConfiguredAiProvider("OPENROUTER");
    expect(first?.model).toBe("thinkingmachines/inkling-small:free");
    expect(second?.model).toBe(first?.model);
    expect(fetchMock).toHaveBeenCalledOnce();
    const catalogRequest = fetchMock.mock.calls[0][1];
    expect(catalogRequest?.headers).toBeUndefined();
    expect(catalogRequest?.body).toBeUndefined();
    await first!.generate({ ...input, tools: [tool], requiredToolName: tool.name });
    expect(requestBody(fetchMock, 1).tool_choice).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
