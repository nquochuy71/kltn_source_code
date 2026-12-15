"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { AlertCircle, Bot, Loader2, MessageCircle, Plus, Send, Square, Terminal, X } from "lucide-react";
import { SpeechInputButton } from "@/components/ui/speech-input-button";
import { AI_CHAT_MESSAGE_MAX_LENGTH } from "../schema";
import { AiMarkdownMessage } from "./AiMarkdownMessage";
import { AiArtifactCard } from "./AiArtifactCard";
import { AiChartCard } from "./AiChartCard";
import { AiMutationConfirmationCard } from "./AiMutationConfirmationCard";
import { AiProviderSelector, useAiProviderSelection } from "./AiProviderSelector";
import { AiSlashCommandMenu } from "./AiSlashCommandMenu";
import { AiDocumentBadge, AiDocumentPicker } from "./AiDocumentPicker";
import { useAiConversationSession } from "./AiConversationSessionProvider";

export function AiFloatingAssistant() {
  const pathname = usePathname();
  const { providers, selectedProvider, selectProvider, isLoadingProviders } = useAiProviderSelection();
  const { session, state: { messages, activeConversationId, error, isSubmitting, activityMessage, isLoadingHistory } } = useAiConversationSession();
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [composerVersion, setComposerVersion] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    void session.initialize();
    inputRef.current?.focus();
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("keydown", closeWithEscape);
    return () => document.removeEventListener("keydown", closeWithEscape);
  }, [isOpen, session]);

  useEffect(() => {
    if (isOpen) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [isOpen, messages, activityMessage]);

  function submitMessage(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!session.submit(message, { pathname, provider: selectedProvider ?? undefined, file: selectedFile ?? undefined })) return;
    setSelectedFile(null);
    setMessage("");
  }

  function startNewConversation() {
    if (isSubmitting || isLoadingHistory) return;
    setComposerVersion(version => version + 1);
    setSelectedFile(null);
    setMessage("");
    session.startNewConversation();
  }

  return (
    <div className="fixed bottom-4 right-4 z-40 md:bottom-6 md:right-6">
      {isOpen && (
        <section
          role="dialog"
          aria-label="Trợ lý AI"
          className="mb-3 flex h-[min(560px,calc(100vh-7rem))] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950 sm:w-96"
        >
          <header className="flex items-center justify-between border-b border-zinc-200 bg-brand-600 px-4 py-3 text-white dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-white/15 p-1.5">
                <Bot className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-semibold">Trợ lý AI</h2>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={startNewConversation}
                title="Cuộc hội thoại mới"
                className="rounded-lg p-1.5 text-white/80 transition hover:bg-white/15 hover:text-white focus:outline-none focus:ring-2 focus:ring-white"
                aria-label="Tạo cuộc hội thoại mới"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Đóng Trợ lý AI"
                className="rounded-lg p-1.5 text-white/80 transition hover:bg-white/15 hover:text-white focus:outline-none focus:ring-2 focus:ring-white"
                aria-label="Đóng Trợ lý AI"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div ref={scrollRef} className="flex flex-1 flex-col gap-3 overflow-y-auto p-4" aria-live="polite">
            {messages.length === 0 && (
              <div className="m-auto text-center">
                <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                  <MessageCircle className="h-5 w-5" aria-hidden="true" />
                </span>
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Bạn cần tra cứu gì?</p>
                <p className="mt-1 text-xs leading-5 text-zinc-500">Hỏi nhanh mà không cần rời khỏi phân hệ đang làm việc.</p>
              </div>
            )}

            {isLoadingHistory && (
              <div className="flex items-center justify-center gap-2 py-3 text-xs text-zinc-500">
                <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
                Đang tải hội thoại gần nhất...
              </div>
            )}

            {messages.map((item) => (
              <div
                key={item.id}
                className={`max-w-[88%] rounded-lg px-3 py-2.5 text-sm leading-5 ${
                  item.role === "user"
                    ? "ml-auto bg-brand-600 text-white"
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
                    compact
                    confirmation={confirmation}
                    onResolved={(resolved) => session.applyConfirmation(item.id, resolved)}
                  />
                ))}
                {item.meta?.artifacts.map((artifact) => (
                  <AiArtifactCard key={artifact.id} artifact={artifact} compact />
                ))}
                {item.meta?.charts.map((chart, index) => (
                  <AiChartCard key={`${chart.sourceMessageId}-${index}`} chart={chart} />
                ))}
              </div>
            ))}

            {isSubmitting && activityMessage && (
              <div className="flex items-center gap-2 text-xs text-zinc-500">
                <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
                {activityMessage}
              </div>
            )}

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {error}
              </div>
            )}
          </div>

          <form onSubmit={submitMessage} className="relative border-t border-zinc-200 p-3 dark:border-zinc-800">
            <AiDocumentPicker file={selectedFile} onChange={setSelectedFile} disabled={isSubmitting || isLoadingHistory} />
            <AiSlashCommandMenu
              compact
              value={message}
              inputRef={inputRef}
              onSelect={(value) => {
                setMessage(value);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
            />
            <label htmlFor="floating-ai-message" className="sr-only">Câu hỏi cho Trợ lý AI</label>
            <div className="rounded-lg border border-zinc-300 p-2 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 dark:border-zinc-700">
              <textarea
                ref={inputRef}
                id="floating-ai-message"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void submitMessage();
                  }
                }}
                rows={2}
                maxLength={AI_CHAT_MESSAGE_MAX_LENGTH}
                placeholder="Nhập câu hỏi hoặc gõ / để chọn lệnh..."
                aria-controls="floating-ai-slash-commands"
                aria-autocomplete="list"
                className="min-h-10 w-full resize-none bg-transparent px-1 py-1 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 dark:text-zinc-100"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMessage("/");
                    requestAnimationFrame(() => inputRef.current?.focus());
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 text-xs font-semibold text-zinc-700 hover:border-brand-500 hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:text-zinc-300"
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  Lệnh /
                </button>
                <div className="flex items-center gap-2">
                <SpeechInputButton key={`${activeConversationId ?? "new"}:${composerVersion}`} inputRef={inputRef} onChange={setMessage} scopeKey={activeConversationId} disabled={isSubmitting || isLoadingHistory} />
                <AiProviderSelector
                  compact
                  providers={providers}
                  selectedProvider={selectedProvider}
                  onSelect={selectProvider}
                  loading={isLoadingProviders}
                  disabled={isSubmitting}
                />
              {isSubmitting ? <button key="stop" type="button" onClick={session.stop}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />Dừng
                </button> : <button
                key="send"
                  type="submit"
                  disabled={(!message.trim() && !selectedFile) || isSubmitting || isLoadingHistory}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white transition hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
                  aria-label="Gửi câu hỏi"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                </button>}
                </div>
              </div>
            </div>
          </form>
        </section>
      )}

      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-expanded="false"
          aria-label="Mở Trợ lý AI"
          title="Mở Trợ lý AI"
          className="ml-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 dark:focus:ring-offset-zinc-950"
        >
          <Bot className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
