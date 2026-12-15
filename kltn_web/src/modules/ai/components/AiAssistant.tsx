"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  Bot,
  GripHorizontal,
  History,
  Loader2,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { SpeechInputButton } from "@/components/ui/speech-input-button";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { AI_CHAT_MESSAGE_MAX_LENGTH, type AiChatResponse, type AiConversationSummary } from "../schema";
import { AiMarkdownMessage } from "./AiMarkdownMessage";
import { AiArtifactCard } from "./AiArtifactCard";
import { AiChartCard } from "./AiChartCard";
import { AiMutationConfirmationCard } from "./AiMutationConfirmationCard";
import { AiProviderSelector, useAiProviderSelection } from "./AiProviderSelector";
import { AiSlashCommandMenu } from "./AiSlashCommandMenu";
import { AiDocumentBadge, AiDocumentPicker } from "./AiDocumentPicker";
import { useAiConversationSession } from "./AiConversationSessionProvider";

const EXAMPLE_QUESTIONS = [
  "AI làm được gì?",
  "Cho tôi biết công nợ khách hàng",
  "Tra cứu tình trạng hợp đồng",
  "Hướng dẫn quy trình chấm công",
];

const PROMPT_MIN_HEIGHT = 48;
const PROMPT_MAX_HEIGHT = 480;
const PROMPT_KEYBOARD_STEP = 24;

const DOMAIN_LABELS: Record<AiChatResponse["domain"], string> = {
  system: "Hệ thống",
  knowledge: "Kiến thức nội bộ",
  sales: "Kinh doanh",
  crm: "Khách hàng",
  contracts: "Hợp đồng",
  tasks: "Công việc",
  finance: "Tài chính",
  hr: "Nhân sự",
  out_of_scope: "Ngoài phạm vi",
};

function formatConversationDate(value: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function AiAssistant({ initialMessage = "", userName }: { initialMessage?: string; userName?: string | null }) {
  const pathname = usePathname();
  const confirm = useConfirm();
  const { providers, selectedProvider, selectProvider, isLoadingProviders } = useAiProviderSelection();
  const [message, setMessage] = useState(initialMessage);
  const [composerVersion, setComposerVersion] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [promptHeight, setPromptHeight] = useState(PROMPT_MIN_HEIGHT);
  const { session, state: { messages, conversations, activeConversationId, error, isSubmitting, activityMessage, isLoadingHistory } } = useAiConversationSession();
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const followReplies = useRef(true);
  const promptDrag = useRef<{ pointerId: number; y: number; height: number } | null>(null);
  const messageLength = message.trim().length;
  const overMessageLimit = messageLength > AI_CHAT_MESSAGE_MAX_LENGTH;

  function resizePrompt(height: number) {
    const maxHeight = Math.min(PROMPT_MAX_HEIGHT, Math.floor(window.innerHeight / 2));
    setPromptHeight(Math.max(PROMPT_MIN_HEIGHT, Math.min(maxHeight, Math.round(height))));
  }

  useEffect(() => { void session.initialize(); }, [session]);

  useEffect(() => {
    const transcript = transcriptRef.current;
    if (transcript && followReplies.current) transcript.scrollTop = transcript.scrollHeight;
  }, [messages, activityMessage, isLoadingHistory]);

  function openConversation(conversationId: string) {
    setMobileHistoryOpen(false);
    followReplies.current = true;
    void session.openConversation(conversationId);
  }

  function startNewConversation() {
    if (isSubmitting || isLoadingHistory) return;
    setMobileHistoryOpen(false);
    setComposerVersion(version => version + 1);
    setSelectedFile(null);
    setMessage("");
    followReplies.current = true;
    session.startNewConversation();
  }

  async function removeConversation(conversation: AiConversationSummary) {
    const accepted = await confirm({
      title: "Xóa cuộc hội thoại",
      description: `Xóa “${conversation.title}”? Nội dung tin nhắn và phần chữ đã trích xuất từ tệp sẽ bị xóa vĩnh viễn. Tệp gốc trong chat nội bộ không bị xóa.`,
      confirmLabel: "Xóa hội thoại",
      cancelLabel: "Hủy",
      variant: "danger",
    });
    if (!accepted) return;

    try {
      if (await session.removeConversation(conversation.id)) toast.success("Đã xóa vĩnh viễn nội dung cuộc hội thoại");
    } catch (deleteError) {
      toast.error(deleteError instanceof Error ? deleteError.message : "Không thể xóa cuộc hội thoại.");
    }
  }

  function submitMessage(prompt: string) {
    if (!session.submit(prompt, { pathname, provider: selectedProvider ?? undefined, file: selectedFile ?? undefined })) return;
    followReplies.current = true;
    setSelectedFile(null);
    setMessage("");
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitMessage(message);
  }

  return (
    <div className="grid h-full min-h-96 grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 lg:min-h-72 lg:grid-cols-[280px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
      <aside className="relative z-20 flex min-h-0 min-w-0 flex-col border-b border-zinc-200 bg-zinc-50/70 p-2 dark:border-zinc-800 dark:bg-zinc-900/40 sm:p-3 lg:z-auto lg:overflow-hidden lg:border-b-0 lg:border-r">
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            onClick={startNewConversation}
            disabled={isSubmitting || isLoadingHistory}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand-600 px-2 py-2.5 text-xs font-semibold text-white transition hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3 sm:text-sm"
          >
            <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            Cuộc hội thoại mới
          </button>
          <button
            type="button"
            aria-expanded={mobileHistoryOpen}
            aria-controls="ai-conversation-history"
            onClick={() => setMobileHistoryOpen((open) => !open)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-semibold text-zinc-700 focus-visible:outline-2 focus-visible:outline-brand-500 lg:hidden"
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Lịch sử
          </button>
        </div>

        <div className="mt-4 hidden shrink-0 items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-zinc-500 lg:flex">
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          Lịch sử
        </div>

        <div
          id="ai-conversation-history"
          className={`${mobileHistoryOpen ? "block" : "hidden"} absolute inset-x-0 top-full max-h-[min(40dvh,16rem)] min-h-0 space-y-1 overflow-y-auto overscroll-contain border-b border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-800 dark:bg-zinc-900 lg:static lg:mt-2 lg:block lg:max-h-none lg:flex-1 lg:border-0 lg:bg-transparent lg:p-0 lg:pr-1 lg:shadow-none dark:lg:bg-transparent`}
        >
          {isLoadingHistory && conversations.length === 0 ? (
            <div className="flex items-center gap-2 px-2 py-3 text-xs text-zinc-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" aria-hidden="true" />
              Đang tải lịch sử...
            </div>
          ) : conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs leading-5 text-zinc-500">Chưa có cuộc hội thoại nào.</p>
          ) : (
            conversations.map((conversation) => (
              <div
                key={conversation.id}
                className={`group flex items-start rounded-lg transition ${
                  activeConversationId === conversation.id
                    ? "bg-brand-50 text-brand-800 dark:bg-brand-950/40 dark:text-brand-200"
                    : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"
                }`}
              >
                <button
                  type="button"
                  onClick={() => void openConversation(conversation.id)}
                  disabled={isLoadingHistory || isSubmitting}
                  className="min-w-0 flex-1 px-2.5 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
                >
                  <span
                    className="line-clamp-2 text-xs font-medium leading-4 text-zinc-900 dark:text-zinc-100 break-words"
                    title={conversation.title}
                  >
                    {conversation.title}
                  </span>
                  <span className="mt-1 block text-[10px] text-zinc-400">
                    {formatConversationDate(conversation.updatedAt)} · {conversation.messageCount} tin nhắn
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void removeConversation(conversation)}
                  disabled={isLoadingHistory}
                  title="Xóa cuộc hội thoại"
                  aria-label={`Xóa cuộc hội thoại ${conversation.title}`}
                  className="mt-1.5 mr-1 rounded-lg p-1.5 text-zinc-400 opacity-100 transition hover:bg-red-50 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-500 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <section className="flex min-h-0 min-w-0 flex-col overflow-y-auto overscroll-contain">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-3 py-3 dark:border-zinc-800 sm:gap-4 sm:px-5 sm:py-4">
          <div>
            <h2 className="font-semibold text-zinc-950 dark:text-zinc-50">Hội thoại</h2>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 sm:px-3">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {isSubmitting ? "Đang xử lý" : activeConversationId ? "Lịch sử hội thoại" : "Hội thoại mới"}
          </span>
        </div>

        <div
          ref={transcriptRef}
          onScroll={(event) => {
            const transcript = event.currentTarget;
            followReplies.current = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 48;
          }}
          className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-3 sm:p-5"
          aria-live="polite"
        >
          {isLoadingHistory && messages.length > 0 && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/75 text-sm text-zinc-500 backdrop-blur-sm dark:bg-zinc-950/75">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
              Đang tải cuộc hội thoại...
            </div>
          )}

          {messages.length === 0 ? (
            <div className="m-auto flex max-w-xl flex-col items-center text-center">
              <div className="mb-4 rounded-lg bg-brand-50 p-4 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                <Bot className="h-8 w-8" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">Xin chào {userName?.trim() || "bạn"}, tôi có thể giúp gì cho bạn?</h3>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {EXAMPLE_QUESTIONS.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => void submitMessage(question)}
                    className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-brand-700 dark:hover:bg-brand-950/30"
                  >
                    {question}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((item) => (
              <div
                key={item.id}
                className={`flex gap-3 ${item.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {item.role === "assistant" && (
                  <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                    <Bot className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}
                <div
                  className={`min-w-0 max-w-[85%] rounded-lg px-4 py-3 text-sm leading-6 [overflow-wrap:anywhere] ${
                    item.role === "user"
                      ? "bg-brand-600 text-white"
                      : "border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                  }`}
                >
                  {item.documents?.map((document) => <AiDocumentBadge key={document.name} document={document} />)}
                  {item.role === "assistant" ? (
                    <AiMarkdownMessage content={item.content} />
                  ) : (
                    <p className="whitespace-pre-wrap">{item.content}</p>
                  )}
                  {item.meta?.confirmations.map((confirmation) => (
                    <AiMutationConfirmationCard
                      key={confirmation.id}
                      confirmation={confirmation}
                      onResolved={(resolved) => session.applyConfirmation(item.id, resolved)}
                    />
                  ))}
                  {item.meta?.artifacts.map((artifact) => (
                    <AiArtifactCard key={artifact.id} artifact={artifact} />
                  ))}
                  {item.meta?.charts.map((chart, index) => (
                    <AiChartCard key={`${chart.sourceMessageId}-${index}`} chart={chart} />
                  ))}
                  {item.meta && item.meta.status === "rejected" && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-zinc-200/70 pt-2 text-[11px] text-zinc-500 dark:border-zinc-700">
                      <span>{DOMAIN_LABELS[item.meta.domain]}</span>
                      <span aria-hidden="true">•</span>
                      <span>Đã chặn</span>
                    </div>
                  )}
                </div>
                {item.role === "user" && (
                  <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    <UserRound className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}
              </div>
            ))
          )}

          {isSubmitting && activityMessage && (
            <div className="flex items-center gap-3 text-sm text-zinc-500">
              <span className="h-2 w-2 animate-pulse rounded-full bg-brand-500" />
              {activityMessage}
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="relative shrink-0 border-t border-zinc-200 p-2 dark:border-zinc-800 sm:p-4">
          <AiDocumentPicker file={selectedFile} onChange={setSelectedFile} disabled={isSubmitting || isLoadingHistory} />
          <AiSlashCommandMenu
            value={message}
            inputRef={messageInputRef}
            onSelect={(value) => {
              setMessage(value);
              requestAnimationFrame(() => messageInputRef.current?.focus());
            }}
          />
          <label htmlFor="ai-message" className="sr-only">Câu hỏi cho Trợ lý AI</label>
          <div className="relative flex flex-col gap-2 rounded-lg border border-zinc-300 bg-white p-2 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 dark:border-zinc-700 dark:bg-zinc-950 sm:flex-row sm:items-end sm:gap-3">
            <div
              role="separator"
              tabIndex={0}
              aria-label="Điều chỉnh chiều cao ô nhập câu hỏi"
              aria-controls="ai-message"
              aria-orientation="horizontal"
              aria-valuemin={PROMPT_MIN_HEIGHT}
              aria-valuemax={PROMPT_MAX_HEIGHT}
              aria-valuenow={promptHeight}
              title="Kéo lên để mở rộng, kéo xuống để thu gọn"
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0 || !messageInputRef.current) return;
                promptDrag.current = { pointerId: event.pointerId, y: event.clientY, height: messageInputRef.current.offsetHeight };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const drag = promptDrag.current;
                if (drag?.pointerId === event.pointerId) resizePrompt(drag.height + drag.y - event.clientY);
              }}
              onLostPointerCapture={() => { promptDrag.current = null; }}
              onKeyDown={(event) => {
                const height = messageInputRef.current?.offsetHeight ?? promptHeight;
                if (event.key === "ArrowUp") resizePrompt(height + PROMPT_KEYBOARD_STEP);
                else if (event.key === "ArrowDown") resizePrompt(height - PROMPT_KEYBOARD_STEP);
                else if (event.key === "Home") resizePrompt(PROMPT_MIN_HEIGHT);
                else if (event.key === "End") resizePrompt(PROMPT_MAX_HEIGHT);
                else return;
                event.preventDefault();
              }}
              className="absolute top-0 left-1/2 z-10 flex h-5 w-12 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize touch-none select-none items-center justify-center rounded-full border border-zinc-300 bg-white text-zinc-500 hover:border-brand-400 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-500 dark:border-zinc-700 dark:bg-zinc-950"
            >
              <GripHorizontal size={15} aria-hidden="true" />
            </div>
            <textarea
              ref={messageInputRef}
              id="ai-message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void submitMessage(message);
                }
              }}
              rows={2}
              style={{ height: promptHeight }}
              placeholder="Nhập câu hỏi hoặc gõ / để chọn lệnh..."
              aria-controls="ai-slash-commands"
              aria-autocomplete="list"
              aria-describedby="ai-message-limit"
              aria-invalid={overMessageLimit || undefined}
              className="max-h-[50dvh] min-h-12 min-w-0 resize-none bg-transparent px-2 py-1.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 sm:flex-1 dark:text-zinc-100"
            />
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 sm:gap-3">
              <SpeechInputButton key={`${activeConversationId ?? "new"}:${composerVersion}`} inputRef={messageInputRef} onChange={setMessage} scopeKey={activeConversationId} disabled={isSubmitting || isLoadingHistory} className="h-9 w-9" />
              <AiProviderSelector
                providers={providers}
                selectedProvider={selectedProvider}
                onSelect={selectProvider}
                loading={isLoadingProviders}
                disabled={isSubmitting}
                compact
              />
              {isSubmitting ? <button key="stop" type="button" onClick={session.stop}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-300 px-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
                <Square className="h-4 w-4" aria-hidden="true" />Dừng
              </button> : <button
                key="send"
                type="submit"
                disabled={(!messageLength && !selectedFile) || overMessageLimit || isSubmitting || isLoadingHistory}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white transition hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus:ring-offset-zinc-950"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Gửi
              </button>}
            </div>
          </div>
          <div className="mt-2 flex items-center justify-end gap-2 text-[11px] text-zinc-500 sm:justify-between">
            <span className="sr-only min-w-0 flex-1 items-center gap-2 leading-tight sm:not-sr-only sm:flex">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
              Lịch sử thuộc riêng tài khoản và không làm thay đổi quyền truy cập dữ liệu.
            </span>
            <span id="ai-message-limit" className={overMessageLimit ? "font-medium text-red-700" : "tabular-nums"}>
              {messageLength.toLocaleString("vi-VN")}/{AI_CHAT_MESSAGE_MAX_LENGTH.toLocaleString("vi-VN")} ký tự
              {overMessageLimit && " · Vượt giới hạn gửi"}
            </span>
            <button
              type="button"
              onClick={() => {
                setMessage("/");
                requestAnimationFrame(() => messageInputRef.current?.focus());
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-300 px-2 py-1 font-semibold text-zinc-700 hover:border-brand-500 hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:text-zinc-300"
            >
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              Lệnh /
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
