import type { AiDomain, AiIntent } from "./schema";
import { AppError } from "@/lib/errors";
import {
  getAiProviderSettings,
  getAiProviderSecret,
  type AiProviderName,
} from "./settings";
import type { FunctionDeclaration } from "./tools/tool-declarations";
import { compileToolDeclarationsForProvider } from "./tools/tool-declarations";
import type { CanonicalToolCall } from "./tools/tool-contract";
import { aiProviderRetryDelay, assertProviderPayload } from "./provider-error";
import { estimateProviderTokenReservation, getGroqRateLimitGate, type AiProviderWait } from "./provider-rate-limit";
import { estimateGeminiInputTokens, getGeminiRateLimitGate } from "./gemini-rate-limit";
import { delayAiRetry, normalizeAiCancellation, throwIfAiCancelled, waitForAiOperation } from "./cancellation";

// ─── Types ───────────────────────────────────────────────────────────

export type AiProviderInput = {
  systemPrompt: string;
  message: string;
  domain: AiDomain;
  intent: AiIntent;
  allowedDomainLabels: string[];
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  tools?: FunctionDeclaration[];
  /** Tool selected by the backend router that must run before a factual answer. */
  requiredToolName?: string;
  /** Emits provider-generated text as it arrives. Tool arguments are never exposed. */
  onTextDelta?: (delta: string) => void;
  /** Server-owned cancellation/deadline, never inferred from model output. */
  signal?: AbortSignal;
  /** Server-selected output bound for this provider call. */
  maxOutputTokens?: number;
  /** Use less Gemini reasoning for a short response based on prepared data. */
  preferLowGeminiThinking?: boolean;
  /** Progress only; never includes provider payloads, credentials or prompts. */
  onRateLimitWait?: AiProviderWait;
  /** Explicit authenticated connection check only; never exposed by chat input. */
  recheckProviderQuota?: boolean;
};

/**
 * Kết quả từ một lần generate.
 * - `text`: câu trả lời cuối cùng (null nếu LLM muốn gọi tool).
 * - `functionCalls`: danh sách tool calls LLM yêu cầu thực thi.
 */
export type AiProviderResult = {
  text: string | null;
  functionCalls: CanonicalToolCall[];
  usage: AiTokenUsage;
  /** Provider-owned state for the current tool-calling request only. */
  continuationState: AiProviderContinuationState;
};

export type AiProviderContinuationState = {
  provider: "foundation" | "openai" | "gemini" | "groq" | "ollama" | "openrouter";
  messages: unknown[];
};

export type AiTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

export type FunctionCallResponse = {
  name: string;
  response: unknown;
};

export interface AiProvider {
  name: "foundation" | "openai" | "gemini" | "groq" | "ollama" | "openrouter";
  model: string;
  generate(input: AiProviderInput): Promise<AiProviderResult>;
  /** Gửi kết quả function call về cho LLM để tiếp tục suy luận. */
  continueWithFunctionResults(
    input: AiProviderInput,
    priorState: AiProviderContinuationState,
    functionResults: FunctionCallResponse[],
  ): Promise<AiProviderResult>;
  supportsFunctionCalling: boolean;
}

// ─── Foundation Provider (offline fallback) ──────────────────────────

const DOMAIN_LABELS: Partial<Record<AiDomain, string>> = {
  sales: "Kinh doanh",
  crm: "Khách hàng",
  contracts: "Hợp đồng",
  tasks: "Vận hành & Công việc",
  finance: "Tài chính & Công nợ",
  hr: "Nhân sự & Chấm công",
};

export const foundationAiProvider: AiProvider = {
  name: "foundation",
  model: "foundation",
  supportsFunctionCalling: false,

  async generate(input) {
    throwIfAiCancelled(input.signal);
    if (input.intent === "GREETING") {
      return {
        text: `Xin chào! Tôi là Trợ lý AI nội bộ. Tài khoản của bạn được phép tra cứu: ${input.allowedDomainLabels.join(", ") || "chưa có phân hệ dữ liệu nào"}.`,
        functionCalls: [],
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        continuationState: { provider: "foundation", messages: [] },
      };
    }

    if (input.intent === "CAPABILITIES") {
      return {
        text: `Tôi chỉ hỗ trợ nghiệp vụ ERP/CRM nội bộ. Phạm vi hiện tại của bạn: ${input.allowedDomainLabels.join(", ") || "chưa có phân hệ dữ liệu nào"}.`,
        functionCalls: [],
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        continuationState: { provider: "foundation", messages: [] },
      };
    }

    const domainLabel = DOMAIN_LABELS[input.domain] ?? "kiến thức nội bộ";
    return {
      text: `Trợ lý AI xác nhận yêu cầu thuộc phân hệ ${domainLabel}. Để sử dụng đầy đủ khả năng suy luận thông minh, vui lòng cấu hình API Key cho Gemini hoặc OpenAI trong phần Cài đặt AI.`,
      functionCalls: [],
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      continuationState: { provider: "foundation", messages: [] },
    };
  },

  async continueWithFunctionResults() {
    return {
      text: "Bản Foundation không hỗ trợ Function Calling. Vui lòng cấu hình Gemini hoặc OpenAI.",
      functionCalls: [],
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      continuationState: { provider: "foundation", messages: [] },
    };
  },
};

// ─── Helper utilities ────────────────────────────────────────────────

async function readProviderResponse(response: Response, providerLabel: string, signal?: AbortSignal): Promise<unknown> {
  const payload: unknown = await waitForAiOperation(response.json(), signal).catch((error: unknown) => {
    throwIfAiCancelled(signal);
    if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) throw error;
    return null;
  });
  throwIfAiCancelled(signal);
  assertProviderPayload(payload, providerLabel, response.status, response.headers);
  return payload;
}

/** Public capabilities only: never send keys, conversation text, or files here. */
let openRouterCatalog: {
  expiresAt: number;
  parameters: Map<string, ReadonlySet<string>>;
} | undefined;
let openRouterCatalogRequest: Promise<Map<string, ReadonlySet<string>> | null> | undefined;

async function getOpenRouterSupportedParameters(model: string): Promise<ReadonlySet<string> | undefined> {
  if (openRouterCatalog && openRouterCatalog.expiresAt > Date.now()) {
    return openRouterCatalog.parameters.get(model);
  }
  if (!openRouterCatalogRequest) {
    openRouterCatalogRequest = (async () => {
      try {
        const signal = AbortSignal.timeout(5_000);
        const response = await fetch("https://openrouter.ai/api/v1/models", { signal });
        if (!response.ok) return null;
        const payload: unknown = await waitForAiOperation(response.json(), signal);
        const data = payload && typeof payload === "object"
          ? (payload as { data?: unknown }).data : undefined;
        if (!Array.isArray(data)) return null;
        const parameters = new Map<string, ReadonlySet<string>>();
        for (const entry of data.slice(0, 2_000)) {
          if (!entry || typeof entry !== "object") continue;
          const item = entry as { id?: unknown; supported_parameters?: unknown };
          if (typeof item.id !== "string" || !Array.isArray(item.supported_parameters)) continue;
          parameters.set(item.id, new Set(item.supported_parameters.filter(
            (value): value is string => typeof value === "string",
          )));
        }
        return parameters;
      } catch {
        // A catalog outage must not switch the user's model or send unsupported
        // optional parameters. Native tools + server validation remain required.
        return null;
      }
    })().then((parameters) => {
      openRouterCatalog = { parameters: parameters ?? new Map(),
        expiresAt: Date.now() + (parameters ? 300_000 : 30_000) };
      return parameters;
    }).finally(() => { openRouterCatalogRequest = undefined; });
  }
  return (await openRouterCatalogRequest)?.get(model);
}

function assertProviderOutputComplete(finishReason: unknown, label: string): void {
  if (finishReason === "length" || finishReason === "MAX_TOKENS") {
    throw new AppError("AI_PROVIDER_OUTPUT_LIMIT",
      `${label}: Phản hồi bị cắt vì hết ngân sách token (có thể bao gồm token suy luận). Hãy thu hẹp yêu cầu hoặc chọn model phù hợp; bản trả lời chưa hoàn chỉnh không được sử dụng.`,
      502);
  }
}

function geminiGenerationConfig(model: string, input: AiProviderInput, requiredToolName?: string): Record<string, unknown> {
  const dashboardTurn = input.tools?.some((tool) => tool.name === "manage_dynamic_dashboard");
  const lightweightOutput = (input.intent === "DOCUMENT_SUMMARY" && input.maxOutputTokens !== undefined)
    || requiredToolName === "classify_request" || input.preferLowGeminiThinking;
  const config: Record<string, unknown> = /^gemini-[34]/.test(model) ? {} : { temperature: 0.3 };
  const maxOutputTokens = input.maxOutputTokens ?? (dashboardTurn ? undefined : 1500);
  if (maxOutputTokens !== undefined) config.max_output_tokens = maxOutputTokens;
  // Keep short responses from running out of output tokens while reasoning.
  if (lightweightOutput && model.startsWith("gemini-2.5-flash")) {
    config.thinking_config = { thinking_budget: 0 };
  } else if (input.preferLowGeminiThinking && /^gemini-3\.5-flash(?:-|$)/.test(model)) {
    config.thinking_config = { thinking_level: "MINIMAL" };
  }
  return config;
}

function openAiGenerationConfig(
  provider: "openai" | "groq" | "ollama" | "openrouter",
  model: string,
  maxOutputTokens: number,
  lightweightOutput: boolean,
): Record<string, unknown> {
  const openAiReasoning = provider === "openai" && /^(?:gpt-[56](?:[.-]|$)|o[134](?:[.-]|$))/.test(model);
  return {
    ...(provider === "openai" || provider === "groq"
      ? { max_completion_tokens: maxOutputTokens }
      : { max_tokens: maxOutputTokens }),
    ...(openAiReasoning ? {} : { temperature: provider === "ollama" ? 0 : 0.3 }),
    // Supported by GPT-5.1+ (including this project's GPT-5.6 Luna default).
    // Older reasoning models keep their default and may require a larger cap.
    ...(lightweightOutput && provider === "openai" && /^gpt-5\.[1-9]\d*(?:[.-]|$)/.test(model)
      ? { reasoning_effort: "none" } : {}),
    ...(lightweightOutput && provider === "groq" && /^openai\/gpt-oss-(?:20b|120b)$/.test(model)
      ? { reasoning_effort: "low" } : {}),
  };
}

async function requestProvider(url: string, init: RequestInit, providerLabel: string): Promise<Response> {
  try {
    throwIfAiCancelled(init.signal ?? undefined);
    return await fetch(url, init);
  } catch (error) {
    throwIfAiCancelled(init.signal ?? undefined);
    const timedOut = error instanceof Error
      && (error.name === "AbortError" || error.name === "TimeoutError");
    throw new AppError(
      timedOut ? "AI_PROVIDER_TIMEOUT" : "AI_PROVIDER_UNAVAILABLE",
      timedOut
        ? `${providerLabel} phản hồi quá thời gian cho phép.`
        : `Không thể kết nối tới ${providerLabel}.`,
      502,
    );
  }
}

async function readSseResponse(
  response: Response,
  providerLabel: string,
  onData: (payload: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAiCancelled(signal);
  if (!response.ok) {
    await readProviderResponse(response, providerLabel, signal);
    return;
  }
  if (!response.body) {
    throw new AppError("AI_EMPTY_RESPONSE", `${providerLabel} không trả về luồng dữ liệu.`, 502);
  }

  const reader = response.body.getReader();
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener("abort", abort, { once: true });
  const decoder = new TextDecoder();
  let buffer = "";

  const consumeLine = (line: string) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    let payload: unknown;
    try {
      payload = JSON.parse(data) as unknown;
    } catch {
      throw new AppError(
        "AI_PROVIDER_ERROR",
        `${providerLabel} trả về một phần dữ liệu streaming không hợp lệ.`,
        502,
      );
    }
    assertProviderPayload(payload, providerLabel, response.status, response.headers);
    onData(payload);
  };

  try {
    while (true) {
      const { value, done } = await waitForAiOperation(reader.read(), signal);
      throwIfAiCancelled(signal);
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) consumeLine(line);
      if (done) break;
    }
    consumeLine(buffer);
  } finally {
    signal?.removeEventListener("abort", abort);
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

// ─── Gemini Provider (Function Calling) ──────────────────────────────

function buildGeminiContents(
  input: AiProviderInput,
): Array<{ role: string; parts: Array<{ text: string }> }> {
  const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];

  if (input.history?.length) {
    for (const msg of input.history) {
      if (!msg.content.trim()) continue;
      const role = msg.role === "user" ? "user" : "model";
      const previous = contents.at(-1);
      if (previous?.role === role) previous.parts.push({ text: msg.content });
      else contents.push({ role, parts: [{ text: msg.content }] });
    }
  }

  if (contents.at(-1)?.role === "user") contents.at(-1)!.parts.push({ text: input.message });
  else contents.push({ role: "user", parts: [{ text: input.message }] });
  return contents;
}

type ParsedProviderResult = Omit<AiProviderResult, "continuationState">;

function parseGeminiResult(payload: unknown): {
  result: ParsedProviderResult;
  rawContent: Record<string, unknown>;
} {
  if (!payload || typeof payload !== "object") {
    throw new AppError("AI_EMPTY_RESPONSE", "Gemini không trả về nội dung.", 502);
  }

  const candidates = (payload as { candidates?: unknown[] }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new AppError("AI_EMPTY_RESPONSE", "Gemini không trả về candidates.", 502);
  }
  assertProviderOutputComplete((candidates[0] as { finishReason?: unknown }).finishReason, "Gemini");

  const content = (candidates[0] as { content?: Record<string, unknown> }).content;
  if (!content || !Array.isArray(content.parts)) {
    throw new AppError("AI_EMPTY_RESPONSE", "Gemini không trả về content parts.", 502);
  }

  const functionCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const textParts: string[] = [];

  for (const part of content.parts) {
    if (!part || typeof part !== "object") continue;
    const partObj = part as Record<string, unknown>;

    if (partObj.functionCall && typeof partObj.functionCall === "object") {
      const fc = partObj.functionCall as { name?: string; args?: Record<string, unknown> };
      if (fc.name) {
        functionCalls.push({ name: fc.name, args: fc.args ?? {} });
      }
    }

    if (partObj.thought !== true && typeof partObj.text === "string" && partObj.text) {
      textParts.push(partObj.text);
    }
  }

  if (textParts.length === 0 && functionCalls.length === 0) {
    throw new AppError("AI_EMPTY_RESPONSE", "Gemini chưa tạo được nội dung hoặc yêu cầu công cụ.", 502);
  }

  return {
    result: {
      text: textParts.length > 0 ? textParts.join("\n") : null,
      functionCalls,
      usage: parseGeminiUsage(payload),
    },
    // Gemini attaches thoughtSignature to individual parts. Preserve the
    // complete model content and replay it unchanged on the next tool turn.
    rawContent: content,
  };
}

function toNonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function parseGeminiUsage(payload: unknown): AiTokenUsage {
  const metadata = payload && typeof payload === "object"
    ? (payload as { usageMetadata?: Record<string, unknown> }).usageMetadata
    : undefined;
  const inputTokens = toNonNegativeInteger(metadata?.promptTokenCount);
  const outputTokens = toNonNegativeInteger(metadata?.candidatesTokenCount);
  return {
    inputTokens,
    outputTokens,
    totalTokens: toNonNegativeInteger(metadata?.totalTokenCount) || inputTokens + outputTokens,
  };
}

function requireContinuationMessages(
  state: AiProviderContinuationState,
  provider: AiProviderContinuationState["provider"],
): unknown[] {
  if (state.provider !== provider || !Array.isArray(state.messages)) {
    throw new AppError(
      "AI_PROVIDER_STATE_INVALID",
      `Trạng thái tiếp tục không thuộc nhà cung cấp ${provider}.`,
      500,
    );
  }
  return state.messages;
}

export function createGeminiProvider(model: string, apiKey: string): AiProvider {
  const baseUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const rateGate = getGeminiRateLimitGate(apiKey, model);

  async function callGeminiStream(
    body: unknown,
    requestContents: Array<Record<string, unknown>>,
    onTextDelta: (delta: string) => void,
    signal?: AbortSignal,
  ): Promise<AiProviderResult> {
    const requestSignal = AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]);
    const response = await requestProvider(`${baseUrl.replace(":generateContent", ":streamGenerateContent")}?alt=sse`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal: requestSignal,
    }, "Gemini");

    if (response.headers.get("content-type")?.includes("application/json")) {
      const payload = await readProviderResponse(response, "Gemini", requestSignal);
      const { result, rawContent } = parseGeminiResult(payload);
      if (result.text) onTextDelta(result.text);
      return { ...result, continuationState: { provider: "gemini", messages: [...requestContents, rawContent] } };
    }

    const parts: Array<Record<string, unknown>> = [];
    const textParts: string[] = [];
    const functionCalls: CanonicalToolCall[] = [];
    let usage: AiTokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    let role = "model";

    await readSseResponse(response, "Gemini", (payload) => {
      if (!payload || typeof payload !== "object") return;
      const parsedUsage = parseGeminiUsage(payload);
      if (parsedUsage.totalTokens > 0) usage = parsedUsage;
      const candidates = (payload as { candidates?: unknown[] }).candidates;
      if (Array.isArray(candidates)) {
        assertProviderOutputComplete((candidates[0] as { finishReason?: unknown } | undefined)?.finishReason, "Gemini");
      }
      const content = Array.isArray(candidates)
        ? (candidates[0] as { content?: Record<string, unknown> } | undefined)?.content
        : undefined;
      if (!content || !Array.isArray(content.parts)) return;
      if (typeof content.role === "string") role = content.role;

      for (const rawPart of content.parts) {
        if (!rawPart || typeof rawPart !== "object") continue;
        const part = rawPart as Record<string, unknown>;
        parts.push(part);
        if (part.thought !== true && typeof part.text === "string" && part.text) {
          textParts.push(part.text);
          onTextDelta(part.text);
        }
        if (part.functionCall && typeof part.functionCall === "object") {
          const call = part.functionCall as { name?: string; args?: Record<string, unknown> };
          if (call.name) functionCalls.push({ name: call.name, args: call.args ?? {} });
        }
      }
    }, requestSignal);

    if (textParts.length === 0 && functionCalls.length === 0) {
      throw new AppError("AI_EMPTY_RESPONSE", "Gemini không trả về content parts.", 502);
    }
    return {
      text: textParts.length > 0 ? textParts.join("") : null,
      functionCalls,
      usage,
      continuationState: {
        provider: "gemini",
        messages: [...requestContents, { role, parts }],
      },
    };
  }

  async function callGeminiOnce(
    body: unknown,
    requestContents: Array<Record<string, unknown>>,
    onTextDelta?: (delta: string) => void,
    signal?: AbortSignal,
  ): Promise<AiProviderResult> {
    throwIfAiCancelled(signal);
    if (onTextDelta) return callGeminiStream(body, requestContents, onTextDelta, signal);
    const requestSignal = AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]);
    const response = await requestProvider(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal: requestSignal,
    }, "Gemini");
    const payload = await readProviderResponse(response, "Gemini", requestSignal);
    const { result, rawContent } = parseGeminiResult(payload);
    return {
      ...result,
      continuationState: {
        provider: "gemini",
        messages: [...requestContents, rawContent],
      },
    };
  }

  async function callGemini(
    body: unknown,
    contents: Array<Record<string, unknown>>,
    input: AiProviderInput,
    retried = false,
  ): Promise<AiProviderResult> {
    const { onTextDelta, signal, onRateLimitWait, recheckProviderQuota } = input;
    let emittedText = false;
    const emit = onTextDelta ? (delta: string) => {
      if (delta) emittedText = true;
      onTextDelta(delta);
    } : undefined;
    try {
      // Network timeout starts only after quota/queue waiting has completed.
      return await rateGate.run(estimateGeminiInputTokens(body), signal, onRateLimitWait, async () => {
        const result = await callGeminiOnce(body, contents, emit, signal);
        rateGate.observeUsage(result.usage.inputTokens);
        return result;
      }, { recheckQuota: recheckProviderQuota });
    } catch (error) {
      throwIfAiCancelled(signal);
      const delay = aiProviderRetryDelay(error);
      if (!retried && !emittedText && delay !== null) {
        if (delay >= 1000) onRateLimitWait?.(delay);
        await delayAiRetry(delay, signal);
        // Retry the HTTP call only, never re-execute the business tool.
        return callGemini(body, contents, input, true);
      }
      throw error;
    }
  }

  return {
    name: "gemini",
    model,
    supportsFunctionCalling: true,

    async generate(input) {
      const contents = buildGeminiContents(input);
      const requiredTool = input.requiredToolName
        ? input.tools?.find((tool) => tool.name === input.requiredToolName)
        : undefined;
      const requiredToolInstruction = requiredTool
        ? `\n\nYêu cầu bắt buộc cho lượt này: gọi tool ${requiredTool.name} trước khi trả lời.`
        : "";
      const body: Record<string, unknown> = {
        system_instruction: { parts: [{ text: `${input.systemPrompt}${requiredToolInstruction}` }] },
        contents,
        generation_config: geminiGenerationConfig(model, input, requiredTool?.name),
      };

      if (input.tools?.length) {
        body.tools = compileToolDeclarationsForProvider("gemini", input.tools);
      }
      if (requiredTool) {
        body.toolConfig = {
          functionCallingConfig: {
            mode: "ANY",
            allowedFunctionNames: [requiredTool.name],
          },
        };
      }

      return callGemini(body, contents, input);
    },

    async continueWithFunctionResults(input, priorState, functionResults) {
      const contents = requireContinuationMessages(priorState, "gemini")
        .map((message) => message as Record<string, unknown>);

      const lastModel = [...contents].reverse().find((content) => content.role === "model");
      const pendingCalls = Array.isArray(lastModel?.parts)
        ? lastModel.parts.flatMap((part) => {
          const call = (part as { functionCall?: { name?: string; id?: string } }).functionCall;
          return call ? [call] : [];
        })
        : [];
      if (pendingCalls.length !== functionResults.length) {
        throw new AppError("AI_PROVIDER_STATE_INVALID", "Số kết quả công cụ không khớp yêu cầu Gemini.", 500);
      }
      const functionResponseParts = functionResults.map((fr, index) => {
        const call = pendingCalls[index];
        if (call.name !== fr.name) {
          throw new AppError("AI_PROVIDER_STATE_INVALID", "Tên công cụ không khớp yêu cầu Gemini.", 500);
        }
        return { functionResponse: {
          name: fr.name,
          ...(call.id ? { id: call.id } : {}),
          response: fr.response,
        } };
      });

      const requestContents = [
        ...contents,
        { role: "user", parts: functionResponseParts },
      ];

      const requiredTool = input.requiredToolName
        ? input.tools?.find((tool) => tool.name === input.requiredToolName)
        : undefined;
      const needsToolCorrection = requiredTool && functionResults.some(({ response }) =>
        response && typeof response === "object" && "error" in response
      );

      const body: Record<string, unknown> = {
        system_instruction: { parts: [{ text: input.systemPrompt + (needsToolCorrection
          ? `\nCấu hình công cụ bị từ chối. Sửa theo lỗi và gọi lại ${requiredTool.name}, giữ nguyên mục tiêu của người dùng.`
          : "") }] },
        contents: requestContents,
        generation_config: geminiGenerationConfig(model, input, requiredTool?.name),
      };

      if (input.tools?.length) {
        body.tools = compileToolDeclarationsForProvider("gemini", input.tools);
        body.toolConfig = { functionCallingConfig: needsToolCorrection
          ? { mode: "ANY", allowedFunctionNames: [requiredTool.name] }
          : { mode: "AUTO" } };
      }

      return callGemini(body, requestContents, input);
    },
  };
}

// ─── OpenAI Provider (Function Calling) ──────────────────────────────

type OpenAiMessage = {
  role: string;
  name?: string;
  content?: string | null;
  tool_calls?: Array<{ id: string; type: string; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
};

function buildOpenAiMessages(
  input: AiProviderInput,
  requiredToolName?: string,
): OpenAiMessage[] {
  const toolInstruction = requiredToolName
    ? `\n\nYêu cầu bắt buộc cho lượt này: gọi tool ${requiredToolName} để lấy dữ liệu hoặc chuẩn bị thao tác. Không trả lời từ kiến thức sẵn có trước khi gọi tool. Chỉ truyền bộ lọc được người dùng nêu rõ; không tự thêm trạng thái hay điều kiện.`
    : "";
  const messages: OpenAiMessage[] = [
    { role: "system", content: `${input.systemPrompt}${toolInstruction}` },
  ];

  if (input.history?.length) {
    for (const msg of input.history) {
      messages.push({ role: msg.role, content: msg.content });
    }
  }

  messages.push({ role: "user", content: input.message });
  return messages;
}

function parseOpenAiResult(payload: unknown, providerLabel = "OpenAI"): ParsedProviderResult {
  assertProviderPayload(payload, providerLabel);
  if (!payload || typeof payload !== "object") {
    throw new AppError("AI_EMPTY_RESPONSE", `${providerLabel} không trả về nội dung.`, 502);
  }

  const choices = (payload as { choices?: unknown[] }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new AppError("AI_EMPTY_RESPONSE", `${providerLabel} không trả về choices.`, 502);
  }
  assertProviderOutputComplete((choices[0] as { finish_reason?: unknown }).finish_reason, providerLabel);

  const message = (choices[0] as { message?: OpenAiMessage }).message;
  if (!message) {
    throw new AppError("AI_EMPTY_RESPONSE", `${providerLabel} không trả về message.`, 502);
  }

  const functionCalls: Array<{ name: string; args: Record<string, unknown> }> = [];

  if (message.tool_calls?.length) {
    for (const tc of message.tool_calls) {
      try {
        const args = typeof tc.function.arguments === "string"
          ? JSON.parse(tc.function.arguments) as Record<string, unknown>
          : (tc.function.arguments ?? {});
        functionCalls.push({
          name: tc.function.name,
          args: typeof args === "object" && args ? args : {},
        });
      } catch {
        functionCalls.push({ name: tc.function.name, args: {} });
      }
    }
  }

  if ((!message.content || !message.content.trim()) && functionCalls.length === 0) {
    throw new AppError("AI_EMPTY_RESPONSE", `${providerLabel} chưa tạo được nội dung hoặc yêu cầu công cụ.`, 502);
  }

  return {
    text: message.content ?? null,
    functionCalls,
    usage: parseOpenAiUsage(payload),
  };
}

function parseOpenAiUsage(payload: unknown): AiTokenUsage {
  const usage = payload && typeof payload === "object"
    ? (payload as { usage?: Record<string, unknown> }).usage
    : undefined;
  const inputTokens = toNonNegativeInteger(usage?.prompt_tokens);
  const outputTokens = toNonNegativeInteger(usage?.completion_tokens);
  return {
    inputTokens,
    outputTokens,
    totalTokens: toNonNegativeInteger(usage?.total_tokens) || inputTokens + outputTokens,
  };
}

function mergeTokenUsage(first: AiTokenUsage, second: AiTokenUsage): AiTokenUsage {
  return {
    inputTokens: first.inputTokens + second.inputTokens,
    outputTokens: first.outputTokens + second.outputTokens,
    totalTokens: first.totalTokens + second.totalTokens,
  };
}

function parseToolRepairEnvelope(
  text: string | null,
  expectedToolName: string,
): CanonicalToolCall | null {
  if (!text) return null;
  const normalized = text.trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    const parsed: unknown = JSON.parse(normalized);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const functionRecord = record.function && typeof record.function === "object" && !Array.isArray(record.function)
      ? record.function as Record<string, unknown>
      : null;
    const rawName = typeof record.name === "string"
      ? record.name
      : typeof functionRecord?.name === "string"
        ? functionRecord.name
        : expectedToolName;
    const name = rawName.split(":").at(-1) ?? rawName;
    if (name !== expectedToolName) return null;
    let rawArgs: unknown = record.arguments
      ?? record.args
      ?? record[expectedToolName]
      ?? functionRecord?.arguments
      ?? record;
    if (typeof rawArgs === "string") {
      rawArgs = JSON.parse(rawArgs) as unknown;
    }
    if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) return null;
    const args = { ...(rawArgs as Record<string, unknown>) };
    delete args.name;
    delete args.function;
    return { name, args };
  } catch {
    return null;
  }
}

export function createOpenAiCompatibleProvider(
  model: string,
  apiKey: string,
  endpoint: string,
  providerLabel: string,
  providerKey: "openai" | "groq" | "ollama" | "openrouter",
  extraHeaders?: Record<string, string>,
  supportedParameters?: ReadonlySet<string>,
): AiProvider {
  const rateGate = providerKey === "groq" ? getGroqRateLimitGate(apiKey, model) : undefined;
  const supportsOptionalParameter = (name: string) => providerKey !== "openrouter"
    || supportedParameters?.has(name) === true;
  const assertToolsSupported = (input: AiProviderInput) => {
    if (providerKey === "openrouter" && input.tools?.length
      && supportedParameters && !supportedParameters.has("tools")) {
      throw new AppError("AI_PROVIDER_TOOLS_UNSUPPORTED",
        "OpenRouter: Model đã chọn không hỗ trợ công cụ cần cho phân tích yêu cầu và tra cứu ERP. Hãy chọn model hỗ trợ tools trong Cấu hình AI.", 422);
    }
  };
  async function parseOpenAiStream(
    response: Response,
    onTextDelta: (delta: string) => void,
    signal?: AbortSignal,
  ): Promise<{ result: ParsedProviderResult; rawMessage: OpenAiMessage }> {
    const contentParts: string[] = [];
    const streamedToolCalls = new Map<number, {
      id: string;
      type: string;
      name: string;
      arguments: string;
    }>();
    let usage: AiTokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };

    await readSseResponse(response, providerLabel, (payload) => {
      if (!payload || typeof payload !== "object") return;
      const parsedUsage = parseOpenAiUsage(payload);
      if (parsedUsage.totalTokens > 0) usage = parsedUsage;
      const choices = (payload as { choices?: unknown[] }).choices;
      if (Array.isArray(choices)) {
        assertProviderOutputComplete((choices[0] as { finish_reason?: unknown } | undefined)?.finish_reason, providerLabel);
      }
      const delta = Array.isArray(choices)
        ? (choices[0] as { delta?: Record<string, unknown> } | undefined)?.delta
        : undefined;
      if (!delta) return;

      if (typeof delta.content === "string" && delta.content) {
        contentParts.push(delta.content);
        onTextDelta(delta.content);
      }

      if (!Array.isArray(delta.tool_calls)) return;
      for (const item of delta.tool_calls) {
        if (!item || typeof item !== "object") continue;
        const chunk = item as {
          index?: number;
          id?: string;
          type?: string;
          function?: { name?: string; arguments?: string };
        };
        const index = typeof chunk.index === "number" ? chunk.index : 0;
        const current = streamedToolCalls.get(index) ?? {
          id: "",
          type: "function",
          name: "",
          arguments: "",
        };
        if (chunk.id) current.id += chunk.id;
        if (chunk.type) current.type = chunk.type;
        if (chunk.function?.name) current.name += chunk.function.name;
        if (chunk.function?.arguments) current.arguments += chunk.function.arguments;
        streamedToolCalls.set(index, current);
      }
    }, signal);

    const toolCalls = [...streamedToolCalls.entries()]
      .sort(([left], [right]) => left - right)
      .map(([index, call]) => ({
        id: call.id || `call_stream_${index}`,
        type: call.type || "function",
        function: { name: call.name, arguments: call.arguments || "{}" },
      }));
    const rawMessage: OpenAiMessage = {
      role: "assistant",
      content: contentParts.length > 0 ? contentParts.join("") : null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    };
    const parsedResult = parseOpenAiResult({ choices: [{ message: rawMessage }] }, providerLabel);
    return { result: { ...parsedResult, usage }, rawMessage };
  }

  async function callApi(body: unknown, onTextDelta?: (delta: string) => void, signal?: AbortSignal, onWait?: AiProviderWait, attempt = 0): Promise<{
    result: ParsedProviderResult;
    rawMessage: OpenAiMessage | null;
  }> {
    const timeoutMs = providerKey === "ollama" ? 120_000 : 60_000;
    throwIfAiCancelled(signal);
    let requestSignal: AbortSignal | undefined;
    const requestHeaders: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...extraHeaders,
    };
    const requestBody = onTextDelta && body && typeof body === "object"
      ? {
        ...(body as Record<string, unknown>),
        stream: true,
        stream_options: { include_usage: true },
      }
      : body;
    let emittedText = false;
    const emitText = onTextDelta ? (delta: string) => {
      emittedText = true;
      onTextDelta(delta);
    } : undefined;
    try {
      const execute = async () => {
        // Rate-limit waiting uses the operation deadline, not the network timeout.
        requestSignal = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
        const response = await requestProvider(endpoint, {
          method: "POST", headers: requestHeaders, body: JSON.stringify(requestBody), signal: requestSignal,
        }, providerLabel);
        rateGate?.observe(response);
        if (response.headers.get("content-type")?.includes("text/event-stream")) {
          return parseOpenAiStream(response, emitText ?? (() => undefined), requestSignal);
        }
        const payload = await readProviderResponse(response, providerLabel, requestSignal);
        const result = parseOpenAiResult(payload, providerLabel);
        if (result.text && emitText) emitText(result.text);
        const choices = (payload as { choices?: Array<{ message?: OpenAiMessage }> }).choices;
        return { result, rawMessage: choices?.[0]?.message ?? null };
      };
      return rateGate
        ? await rateGate.run(estimateProviderTokenReservation(requestBody), signal, onWait, execute)
        : await execute();
    } catch (error) {
      throwIfAiCancelled(signal);
      const retryDelay = aiProviderRetryDelay(error);
      if (attempt === 0 && !emittedText && retryDelay !== null) {
        if (retryDelay >= 1000) onWait?.(retryDelay);
        await delayAiRetry(retryDelay, signal);
        return callApi(body, onTextDelta, signal, onWait, attempt + 1);
      }
      throw normalizeAiCancellation(error, requestSignal);
    }
  }

  return {
    name: providerKey,
    model,
    supportsFunctionCalling: true,

    async generate(input) {
      throwIfAiCancelled(input.signal);
      assertToolsSupported(input);
      const requiredTool = input.requiredToolName
        ? input.tools?.find((tool) => tool.name === input.requiredToolName)
        : undefined;
      const requiredRepairTool = ["ollama", "openrouter"].includes(providerKey)
        ? requiredTool?.name
        : undefined;
      // Local structured output constrains enum values/required fields during
      // decoding. Classification has no executable tools; normalize its JSON
      // into the same canonical envelope used by remote function calling.
      if (providerKey === "ollama" && requiredTool?.name === "classify_request") {
        const classified = await callApi({
          model,
          messages: [{ role: "system", content: `${input.systemPrompt}\nChỉ trả JSON arguments của classify_request, không bọc name/arguments.` },
            { role: "user", content: input.message }],
          temperature: 0,
          max_tokens: 900,
          response_format: { type: "json_schema", json_schema: {
            name: "request_analysis", strict: true,
            schema: { ...requiredTool.parameters, additionalProperties: false },
          } },
        }, undefined, input.signal);
        const parsed = parseToolRepairEnvelope(classified.result.text, requiredTool.name);
        return {
          ...classified.result,
          text: null,
          functionCalls: parsed ? [parsed] : [],
          continuationState: { provider: providerKey, messages: [] },
        };
      }
      const body: Record<string, unknown> = {
        model,
        messages: buildOpenAiMessages(input, requiredTool?.name),
        ...openAiGenerationConfig(providerKey, model,
          input.maxOutputTokens ?? (requiredTool?.name === "manage_dynamic_dashboard" ? 4096 : 1500),
          (input.intent === "DOCUMENT_SUMMARY" && input.maxOutputTokens !== undefined) || requiredTool?.name === "classify_request"),
      };
      if (providerKey === "openai") {
        body.store = false;
      }
      if (providerKey === "openrouter" && !supportsOptionalParameter("temperature")) {
        delete body.temperature;
      }

      if (input.tools?.length) {
        body.tools = compileToolDeclarationsForProvider(providerKey, input.tools);
      }
      if (requiredTool && providerKey !== "ollama" && supportsOptionalParameter("tool_choice")) {
        body.tool_choice = {
          type: "function",
          function: { name: requiredTool.name },
        };
      }
      if (providerKey === "openrouter" && input.tools?.length) {
        body.provider = { require_parameters: true };
      }

      const messages = body.messages as OpenAiMessage[];
      // Suppress prose from the repair path. It is not a final answer.
      let { result, rawMessage } = await callApi(
        body,
        requiredRepairTool ? undefined : input.onTextDelta,
        input.signal,
        input.onRateLimitWait,
      );

      // Some compact local models answer in prose despite a backend-required
      // tool. Retry once in JSON mode and normalize the result as a native call.
      if (requiredRepairTool && result.functionCalls.length === 0 && requiredTool) {
        const wireTool = compileToolDeclarationsForProvider(providerKey, [requiredTool])[0];
        const repairMessages: OpenAiMessage[] = [
          {
            role: "system",
            content:
              (requiredRepairTool === "classify_request" ? `${input.systemPrompt}\n\n` : "") +
              `Chuyển yêu cầu thành đúng một function call ${requiredRepairTool}. ` +
              "Chỉ trả JSON object có dạng {\"name\":\"tool_name\",\"arguments\":{...}}. " +
              "Không giải thích và không tự thêm bộ lọc người dùng không yêu cầu. " +
              `Tool schema: ${JSON.stringify(wireTool)}`,
          },
          ...(input.history ?? []).map((message) => ({
            role: message.role,
            content: message.content,
          })),
          { role: "user", content: input.message },
        ];
        const repairResponse = await callApi({
          model,
          messages: repairMessages,
          max_tokens: requiredRepairTool === "manage_dynamic_dashboard" ? 4096 : 1500,
          ...(supportsOptionalParameter("temperature") ? { temperature: 0 } : {}),
          ...(supportsOptionalParameter("response_format") ? { response_format: { type: "json_object" } } : {}),
        }, undefined, input.signal);
        const repairedCall = parseToolRepairEnvelope(repairResponse.result.text, requiredRepairTool);
        const usage = mergeTokenUsage(result.usage, repairResponse.result.usage);
        if (repairedCall) {
          const syntheticMessage: OpenAiMessage = {
            role: "assistant",
            content: null,
            tool_calls: [{
              id: `call_tool_repair_${Date.now()}`,
              type: "function",
              function: {
                name: repairedCall.name,
                arguments: JSON.stringify(repairedCall.args),
              },
            }],
          };
          result = {
            text: null,
            functionCalls: [repairedCall],
            usage,
          };
          rawMessage = syntheticMessage;
        } else {
          result = { ...result, usage };
        }
      }
      return {
        ...result,
        continuationState: {
          provider: providerKey,
          messages: rawMessage ? [...messages, rawMessage] : messages,
        },
      };
    },

    async continueWithFunctionResults(input, priorState, functionResults) {
      throwIfAiCancelled(input.signal);
      assertToolsSupported(input);
      const messages = requireContinuationMessages(priorState, providerKey)
        .map((message) => message as OpenAiMessage);
      const lastAssistant = [...messages].reverse().find((message) => message.tool_calls?.length);
      const toolCalls = lastAssistant?.tool_calls ?? [];

      for (const [index, fr] of functionResults.entries()) {
        const toolCall = (toolCalls[index] && toolCalls[index].function.name === fr.name)
          ? toolCalls[index]
          : toolCalls.find((tc) => tc.function.name === fr.name);
        if (!toolCall) {
          throw new AppError(
            "AI_PROVIDER_STATE_INVALID",
            `Không tìm thấy tool_call_id hợp lệ cho ${fr.name}.`,
            500,
          );
        }

        messages.push({
          role: "tool",
          name: fr.name,
          content: JSON.stringify(fr.response),
          tool_call_id: toolCall.id,
        });
      }

      const body: Record<string, unknown> = {
        model,
        messages,
        ...openAiGenerationConfig(providerKey, model,
          input.maxOutputTokens ?? (input.tools?.some((tool) => tool.name === "manage_dynamic_dashboard") ? 4096 : 1500),
          (input.intent === "DOCUMENT_SUMMARY" && input.maxOutputTokens !== undefined) || input.requiredToolName === "classify_request"),
      };
      if (providerKey === "openai") {
        body.store = false;
      }
      if (providerKey === "openrouter" && !supportsOptionalParameter("temperature")) {
        delete body.temperature;
      }

      if (input.tools?.length) {
        body.tools = compileToolDeclarationsForProvider(providerKey, input.tools);
      }

      const requiredTool = input.requiredToolName
        ? input.tools?.find((tool) => tool.name === input.requiredToolName)
        : undefined;
      const requiredRepairTool = ["ollama", "openrouter"].includes(providerKey)
        ? requiredTool?.name
        : undefined;
      const hasToolValidationError = functionResults.some(({ response }) => {
        if (!response || typeof response !== "object" || Array.isArray(response)) return false;
        const record = response as Record<string, unknown>;
        return record.success === false || typeof record.error === "string";
      });
      if (requiredTool && hasToolValidationError && providerKey !== "ollama" && supportsOptionalParameter("tool_choice")) {
        body.tool_choice = { type: "function", function: { name: requiredTool.name } };
      }
      if (providerKey === "openrouter" && input.tools?.length) {
        body.provider = { require_parameters: true };
      }
      let { result, rawMessage } = await callApi(
        body,
        hasToolValidationError ? undefined : input.onTextDelta,
        input.signal,
        input.onRateLimitWait,
      );

      // A small local model may describe the correction instead of issuing the
      // corrected call. Convert that response through the same canonical JSON
      // envelope used by the first-turn provider repair.
      if (
        requiredRepairTool
        && hasToolValidationError
        && result.functionCalls.length === 0
        && requiredTool
      ) {
        const wireTool = compileToolDeclarationsForProvider(providerKey, [requiredTool])[0];
        const repairResponse = await callApi({
          model,
          messages: [
            {
              role: "system",
              content:
                `Sửa function call ${requiredRepairTool} theo kết quả kiểm tra gần nhất. ` +
                "Chỉ trả JSON object có dạng {\"name\":\"tool_name\",\"arguments\":{...}}. " +
                "Không giải thích, không bỏ qua lỗi validation và không tự thêm bộ lọc. " +
                `Tool schema: ${JSON.stringify(wireTool)}`,
            },
            ...messages,
          ],
          max_tokens: requiredRepairTool === "manage_dynamic_dashboard" ? 4096 : 1500,
          ...(supportsOptionalParameter("temperature") ? { temperature: 0 } : {}),
          ...(supportsOptionalParameter("response_format") ? { response_format: { type: "json_object" } } : {}),
        }, undefined, input.signal);
        const repairedCall = parseToolRepairEnvelope(repairResponse.result.text, requiredRepairTool);
        const usage = mergeTokenUsage(result.usage, repairResponse.result.usage);
        if (repairedCall) {
          rawMessage = {
            role: "assistant",
            content: null,
            tool_calls: [{
              id: `call_tool_repair_${Date.now()}`,
              type: "function",
              function: {
                name: repairedCall.name,
                arguments: JSON.stringify(repairedCall.args),
              },
            }],
          };
          result = {
            text: null,
            functionCalls: [repairedCall],
            usage,
          };
        } else {
          result = { ...result, usage };
        }
      }
      return {
        ...result,
        continuationState: {
          provider: providerKey,
          messages: rawMessage ? [...messages, rawMessage] : messages,
        },
      };
    },
  };
}

// ─── Provider Factory ────────────────────────────────────────────────

function createProvider(config: {
  provider: AiProviderName;
  model: string;
  apiKey: string;
  endpoint?: string;
}, supportedParameters?: ReadonlySet<string>): AiProvider {
  if (config.provider === "OLLAMA") {
    const base = (config.endpoint || "http://127.0.0.1:11434").replace(/\/+$/, "");
    return createOpenAiCompatibleProvider(
      config.model || "kltn-ai",
      config.apiKey || "ollama",
      `${base}/v1/chat/completions`,
      "Ollama Local",
      "ollama",
    );
  }
  if (config.provider === "GROQ") {
    return createOpenAiCompatibleProvider(
      config.model,
      config.apiKey,
      "https://api.groq.com/openai/v1/chat/completions",
      "Groq",
      "groq",
    );
  }
  if (config.provider === "OPENAI") {
    return createOpenAiCompatibleProvider(
      config.model,
      config.apiKey,
      "https://api.openai.com/v1/chat/completions",
      "OpenAI",
      "openai",
    );
  }
  if (config.provider === "OPENROUTER") {
    return createOpenAiCompatibleProvider(
      config.model || "thinkingmachines/inkling-small:free",
      config.apiKey,
      "https://openrouter.ai/api/v1/chat/completions",
      "OpenRouter",
      "openrouter",
      {
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "KLTN Project",
      },
      supportedParameters,
    );
  }
  return createGeminiProvider(config.model, config.apiKey);
}

export async function getConfiguredAiProvider(requestedProvider?: AiProviderName): Promise<AiProvider | null> {
  const settings = await getAiProviderSettings();
  const providerName = requestedProvider ?? settings.activeProvider;
  if (!settings.enabledProviders.includes(providerName)) {
    throw new AppError(
      "AI_PROVIDER_DISABLED",
      "Nhà cung cấp AI này chưa được Admin bật để sử dụng.",
      403,
    );
  }
  const config = await getAiProviderSecret(providerName);
  if (requestedProvider && !config) {
    throw new AppError(
      "AI_PROVIDER_NOT_CONFIGURED",
      "Nhà cung cấp AI đã chọn chưa được cấu hình đầy đủ.",
      422,
    );
  }
  return config ? createProvider(config, config.provider === "OPENROUTER"
    ? await getOpenRouterSupportedParameters(config.model || "thinkingmachines/inkling-small:free") : undefined) : null;
}

export async function testConfiguredAiProvider(
  providerName: AiProviderName,
  overrides?: { model?: string; apiKey?: string; endpoint?: string },
): Promise<void> {
  const savedConfig = await getAiProviderSecret(providerName);
  const label = providerName === "OPENAI"
    ? "OpenAI"
    : providerName === "GEMINI"
      ? "Gemini"
      : providerName === "GROQ"
        ? "Groq"
        : providerName === "OPENROUTER"
          ? "OpenRouter"
          : "Ollama Local";
  if (!savedConfig && !overrides?.apiKey && providerName !== "OLLAMA") {
    throw new AppError("AI_KEY_MISSING", `Chưa cấu hình cho ${label}.`, 422);
  }
  const config: {
    provider: AiProviderName;
    model: string;
    apiKey: string;
    endpoint?: string;
  } = {
    provider: providerName,
    model: overrides?.model || savedConfig?.model || "",
    apiKey: overrides?.apiKey || savedConfig?.apiKey || (providerName === "OLLAMA" ? "ollama" : ""),
    endpoint: overrides?.endpoint || savedConfig?.endpoint,
  };
  const provider = createProvider(config, config.provider === "OPENROUTER"
    ? await getOpenRouterSupportedParameters(config.model || "thinkingmachines/inkling-small:free") : undefined);
  const result = await provider.generate({
    systemPrompt: "Bạn đang thực hiện kiểm tra kết nối. Chỉ trả lời đúng một từ: OK",
    message: "Kiểm tra kết nối",
    domain: "system",
    intent: "CAPABILITIES",
    allowedDomainLabels: [],
    recheckProviderQuota: true,
  });
  if (!result.text) {
    throw new AppError("AI_EMPTY_RESPONSE", `${label} không trả về nội dung văn bản.`, 502);
  }
}
