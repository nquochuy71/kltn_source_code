import type {
  AiChatResponse,
  AiConversationDetail,
  AiConversationSummary,
  AiMutationConfirmation,
  AiChatRequest,
} from "./schema";
import type { AiChatStreamEvent } from "./chat-stream";
import type { AiChatProviderOption, AiProviderName } from "./provider-catalog";
import { throwIfAiCancelled, waitForAiOperation } from "./cancellation";

type ChatApiResponse =
  | { success: true; data: AiChatResponse }
  | { success: false; message: string };

type ConversationListApiResponse =
  | { success: true; data: AiConversationSummary[] }
  | { success: false; message: string };

type ConversationDetailApiResponse =
  | { success: true; data: AiConversationDetail }
  | { success: false; message: string };

type ProviderListApiResponse =
  | {
    success: true;
    data: { defaultProvider: AiProviderName | null; providers: AiChatProviderOption[] };
  }
  | { success: false; message: string };

export type AiChatStreamHandlers = {
  onEvent?: (event: Exclude<AiChatStreamEvent, { type: "done" | "error" }>) => void;
  signal?: AbortSignal;
  uiContext?: AiChatRequest["uiContext"];
};

function parseStreamEvent(line: string): AiChatStreamEvent {
  const event = JSON.parse(line) as AiChatStreamEvent;
  if (!event || typeof event !== "object" || typeof event.type !== "string") {
    throw new Error("Phản hồi streaming từ Trợ lý AI không hợp lệ.");
  }
  return event;
}

export async function requestAiChat(
  message: string,
  conversationId?: string,
  handlers: AiChatStreamHandlers = {},
  provider?: AiProviderName,
  file?: File,
): Promise<AiChatResponse> {
  throwIfAiCancelled(handlers.signal);
  const form = file ? new FormData() : null;
  if (form && file) {
    form.append("file", file); form.append("message", message);
    if (conversationId) form.append("conversationId", conversationId);
    if (provider) form.append("provider", provider);
  }
  const response = await fetch(file ? "/api/ai/documents/summarize" : "/api/ai/chat", {
    method: "POST",
    headers: file ? undefined : { "Content-Type": "application/json" },
    body: form ?? JSON.stringify({ message, conversationId, provider, uiContext: handlers.uiContext }),
    signal: handlers.signal,
  });
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || !contentType.includes("application/x-ndjson")) {
    const payload = (await response.json().catch(() => null)) as ChatApiResponse | null;
    throw new Error(payload && !payload.success ? payload.message : "Không thể xử lý yêu cầu.");
  }

  if (!response.body) throw new Error("Trợ lý AI không trả về luồng dữ liệu.");
  const reader = response.body.getReader();
  const abort = () => { void reader.cancel().catch(() => undefined); };
  handlers.signal?.addEventListener("abort", abort, { once: true });
  const decoder = new TextDecoder();
  let buffer = "";
  let completed: AiChatResponse | null = null;

  const consumeLine = (line: string) => {
    if (!line.trim()) return;
    const event = parseStreamEvent(line);
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "done") {
      completed = event.data;
      return;
    }
    handlers.onEvent?.(event);
  };

  try {
    while (true) {
      const { value, done } = await waitForAiOperation(reader.read(), handlers.signal);
      throwIfAiCancelled(handlers.signal);
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) consumeLine(line);
      if (done) break;
    }
    consumeLine(buffer);
    throwIfAiCancelled(handlers.signal);
    if (!completed) throw new Error("Luồng phản hồi của Trợ lý AI kết thúc chưa hoàn chỉnh.");
    return completed;
  } finally {
    handlers.signal?.removeEventListener("abort", abort);
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

let providerOptionsRequest: Promise<{
  defaultProvider: AiProviderName | null;
  providers: AiChatProviderOption[];
}> | null = null;

export const AI_PROVIDER_OPTIONS_UPDATED_EVENT = "kltn-ai-provider-options-updated";

export function invalidateAiChatProvidersCache(): void {
  providerOptionsRequest = null;
}

export function listAiChatProviders(): Promise<{
  defaultProvider: AiProviderName | null;
  providers: AiChatProviderOption[];
}> {
  if (!providerOptionsRequest) {
    providerOptionsRequest = fetch("/api/ai/providers", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as ProviderListApiResponse;
        if (!response.ok || !payload.success) {
          throw new Error(payload.success ? "Không thể tải danh sách model AI." : payload.message);
        }
        return payload.data;
      })
      .catch((error) => {
        providerOptionsRequest = null;
        throw error;
      });
  }
  return providerOptionsRequest;
}

export async function listAiConversationHistory(): Promise<AiConversationSummary[]> {
  const response = await fetch("/api/ai/conversations", { cache: "no-store" });
  const payload = (await response.json()) as ConversationListApiResponse;
  if (!response.ok || !payload.success) {
    throw new Error(payload.success ? "Không thể tải lịch sử hội thoại." : payload.message);
  }
  return payload.data;
}

export async function getAiConversationHistory(conversationId: string): Promise<AiConversationDetail> {
  const response = await fetch(`/api/ai/conversations/${encodeURIComponent(conversationId)}`, { cache: "no-store" });
  const payload = (await response.json()) as ConversationDetailApiResponse;
  if (!response.ok || !payload.success) {
    throw new Error(payload.success ? "Không thể tải cuộc hội thoại." : payload.message);
  }
  return payload.data;
}

export async function deleteAiConversationHistory(conversationId: string): Promise<void> {
  const response = await fetch(`/api/ai/conversations/${encodeURIComponent(conversationId)}`, { method: "DELETE" });
  const payload = (await response.json()) as { success: boolean; message?: string };
  if (!response.ok || !payload.success) {
    throw new Error(payload.message ?? "Không thể xóa cuộc hội thoại.");
  }
}

export async function resolveAiMutationConfirmation(
  confirmationId: string,
  decision: "confirm" | "cancel",
): Promise<{ confirmation: AiMutationConfirmation; message: string }> {
  const response = await fetch(`/api/ai/mutations/${encodeURIComponent(confirmationId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision }),
  });
  const payload = (await response.json()) as
    | { success: true; data: { confirmation: AiMutationConfirmation; message: string } }
    | { success: false; message: string };
  if (!response.ok || !payload.success) {
    throw new Error(payload.success ? "Không thể xử lý yêu cầu xác nhận." : payload.message);
  }
  return payload.data;
}
