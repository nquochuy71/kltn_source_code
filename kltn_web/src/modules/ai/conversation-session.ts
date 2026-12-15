import { deleteAiConversationHistory, getAiConversationHistory, listAiConversationHistory, requestAiChat } from "./chat-client";
import { getAiActivityMessage } from "./chat-stream";
import { throwIfAiCancelled } from "./cancellation";
import { AI_DOCUMENT_DEFAULT_MESSAGE, selectedDocumentMetadata } from "./document-schema";
import type { AiProviderName } from "./provider-catalog";
import { AI_CHAT_MESSAGE_MAX_LENGTH, type AiChatResponse, type AiConversationDetail, type AiConversationSummary } from "./schema";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  documents?: AiChatResponse["documents"];
  meta?: Pick<AiChatResponse, "domain" | "status" | "confirmations" | "artifacts" | "charts">;
};

type ConversationState = {
  activeConversationId: string | null;
  conversations: AiConversationSummary[];
  messages: Message[];
  isLoadingHistory: boolean;
  isSubmitting: boolean;
  activityMessage: string | null;
  error: string | null;
};

type PendingReply = { controller: AbortController; responseId: string };
type SubmitOptions = { pathname: string; provider?: AiProviderName; file?: File };

const initialState: ConversationState = {
  activeConversationId: null, conversations: [], messages: [], isLoadingHistory: true,
  isSubmitting: false, activityMessage: null, error: null,
};

function toMessages(conversation: AiConversationDetail): Message[] {
  return conversation.messages.map(({ id, role, content, documents, domain, status, confirmations, artifacts, charts }) => ({
    id, role, content, documents,
    meta: role === "assistant" ? { domain: domain ?? "system", status: status ?? "answered", confirmations, artifacts, charts } : undefined,
  }));
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** One in-memory session for the signed-in dashboard layout, shared by both AI views. */
export class AiConversationSession {
  private state = initialState;
  private listeners = new Set<() => void>();
  private initialized = false;
  private historyVersion = 0;
  private pending: PendingReply | null = null;

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(patch: Partial<ConversationState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  initialize = async () => {
    if (this.initialized) return;
    this.initialized = true;
    const version = ++this.historyVersion;
    try {
      const conversations = await listAiConversationHistory();
      if (version !== this.historyVersion) return;
      this.update({ conversations });
      if (!conversations[0]) return;
      const detail = await getAiConversationHistory(conversations[0].id);
      if (version === this.historyVersion) this.update({ activeConversationId: detail.id, messages: toMessages(detail) });
    } catch (error) {
      if (version === this.historyVersion) this.update({ error: errorMessage(error, "Không thể tải lịch sử hội thoại.") });
    } finally {
      if (version === this.historyVersion) this.update({ isLoadingHistory: false });
    }
  };

  async openConversation(id: string) {
    if (id === this.state.activeConversationId || this.pending || this.state.isLoadingHistory) return;
    const version = ++this.historyVersion;
    this.update({ error: null, isLoadingHistory: true });
    try {
      const detail = await getAiConversationHistory(id);
      if (version === this.historyVersion) this.update({ activeConversationId: detail.id, messages: toMessages(detail) });
    } catch (error) {
      if (version === this.historyVersion) this.update({ error: errorMessage(error, "Không thể tải cuộc hội thoại.") });
    } finally {
      if (version === this.historyVersion) this.update({ isLoadingHistory: false });
    }
  }

  startNewConversation() {
    if (this.pending || this.state.isLoadingHistory) return;
    this.update({ activeConversationId: null, messages: [], error: null });
  }

  async removeConversation(id: string): Promise<boolean> {
    if (this.state.isLoadingHistory) return false;
    const wasActive = this.state.activeConversationId === id;
    const version = ++this.historyVersion;
    const running = wasActive ? this.pending : null;
    if (running) {
      this.pending = null;
      running.controller.abort();
    }
    this.update({ isLoadingHistory: true, ...(running ? {
      isSubmitting: false, activityMessage: null, messages: this.state.messages.filter((item) => item.id !== running.responseId),
    } : {}) });
    try {
      await deleteAiConversationHistory(id);
      if (version !== this.historyVersion) return false;
      const conversations = this.state.conversations.filter((item) => item.id !== id);
      this.update({ conversations, ...(wasActive ? { activeConversationId: null, messages: [], error: null } : {}) });
      try {
        const refreshed = await listAiConversationHistory();
        if (version !== this.historyVersion) return false;
        this.update({ conversations: refreshed });
        if (wasActive && refreshed[0]) {
          const detail = await getAiConversationHistory(refreshed[0].id);
          if (version === this.historyVersion) this.update({ activeConversationId: detail.id, messages: toMessages(detail) });
        }
      } catch (error) {
        if (version === this.historyVersion) this.update({ error: errorMessage(error, "Không thể tải lại lịch sử hội thoại.") });
      }
      return version === this.historyVersion;
    } finally {
      if (version === this.historyVersion) this.update({ isLoadingHistory: false });
    }
  }

  submit(rawMessage: string, options: SubmitOptions): boolean {
    const message = rawMessage.trim() || (options.file ? AI_DOCUMENT_DEFAULT_MESSAGE : "");
    if (!message || message.length > AI_CHAT_MESSAGE_MAX_LENGTH || this.pending || this.state.isLoadingHistory) return false;
    const pending = { controller: new AbortController(), responseId: crypto.randomUUID() };
    this.historyVersion++;
    this.pending = pending;
    const conversationId = this.state.activeConversationId ?? undefined;
    this.update({
      isSubmitting: true, error: null, activityMessage: "Đang tiếp nhận yêu cầu…",
      messages: [...this.state.messages,
        { id: crypto.randomUUID(), role: "user", content: message, documents: options.file ? [selectedDocumentMetadata(options.file)] : [] },
        { id: pending.responseId, role: "assistant", content: "" }],
    });
    void this.receiveReply(message, conversationId, pending, options);
    return true;
  }

  private async receiveReply(
    message: string,
    conversationId: string | undefined,
    pending: PendingReply,
    { pathname, provider, file }: SubmitOptions,
  ) {
    const { controller, responseId } = pending;
    try {
      const data = await requestAiChat(message, conversationId, {
        uiContext: { pathname }, signal: controller.signal,
        onEvent: (event) => {
          if (this.pending !== pending || controller.signal.aborted) return;
          if (event.type === "accepted") this.update({ activeConversationId: event.conversationId });
          else if (event.type === "status") this.update({ activityMessage: event.message });
          else if (event.type === "tool_start" || event.type === "tool_end") {
            this.update({ activityMessage: getAiActivityMessage(event.activity, event.type === "tool_start" ? "start" : "end") });
          } else if (event.type === "token") {
            this.update({ activityMessage: null, messages: this.state.messages.map((item) => item.id === responseId
              ? { ...item, content: item.content + event.delta } : item) });
          }
        },
      }, provider, file);
      if (this.pending !== pending) return;
      throwIfAiCancelled(controller.signal);
      this.update({
        activeConversationId: data.conversationId ?? this.state.activeConversationId,
        messages: this.state.messages.map((item) => item.id === responseId ? {
          id: data.requestId, role: "assistant", content: data.answer, documents: data.documents,
          meta: { domain: data.domain, status: data.status, confirmations: data.confirmations, artifacts: data.artifacts, charts: data.charts },
        } : item),
      });
      void this.refreshHistoryList();
    } catch (error) {
      if (this.pending !== pending) return;
      this.update({
        messages: this.state.messages.filter((item) => item.id !== responseId),
        error: controller.signal.aborted
          ? (file ? "Đã dừng đọc và tóm tắt tệp. Chọn lại tệp nếu muốn thử lại." : "Đã dừng xử lý yêu cầu AI. Thao tác đã hoàn tất trước khi dừng không được hoàn tác.")
          : errorMessage(error, "Không thể kết nối Trợ lý AI."),
      });
    } finally {
      if (this.pending === pending) {
        this.pending = null;
        this.update({ isSubmitting: false, activityMessage: null });
      }
    }
  }

  private async refreshHistoryList() {
    const version = this.historyVersion;
    try {
      const conversations = await listAiConversationHistory();
      if (version === this.historyVersion && !this.state.isLoadingHistory) this.update({ conversations });
    } catch {
      // A history-list refresh failure should not replace a response already received.
    }
  }

  stop = () => { this.pending?.controller.abort(); };

  applyConfirmation(messageId: string, confirmation: AiChatResponse["confirmations"][number]) {
    this.update({ messages: this.state.messages.map((item) => item.id === messageId && item.meta ? {
      ...item, meta: { ...item.meta, confirmations: item.meta.confirmations.map((current) =>
        current.id === confirmation.id ? confirmation : current) },
    } : item) });
  }

  dispose = () => {
    const pending = this.pending;
    this.pending = null;
    pending?.controller.abort();
    this.historyVersion++;
    this.initialized = false;
    this.state = initialState;
  };
}
