"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Loader2, Sparkles, Square, X } from "lucide-react";
import { AiMarkdownMessage } from "@/modules/ai/components/AiMarkdownMessage";
import { AiProviderSelector, useAiProviderSelection } from "@/modules/ai/components/AiProviderSelector";
import { isAiDocumentSupported } from "@/modules/ai/document-schema";
import type { ChatAttachmentItem } from "../types";

function SummaryPanel({ attachment, onClose }: { attachment: ChatAttachmentItem; onClose: () => void }) {
  const { providers, selectedProvider, selectProvider, isLoadingProviders } = useAiProviderSelection();
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const requestRef = useRef<AbortController | null>(null);
  const titleId = useId();
  const [pending, setPending] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; requestRef.current?.abort(); requestRef.current = null; };
  }, []);

  function closeDialog() {
    requestRef.current?.abort(); onClose();
  }

  async function summarize() {
    if (busyRef.current) return;
    const cancellation = new AbortController();
    requestRef.current = cancellation;
    busyRef.current = true; setPending(true); setError(null);
    try {
      const response = await fetch(`/api/chat/attachments/${encodeURIComponent(attachment.id)}/summarize`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: selectedProvider ?? undefined }),
        signal: cancellation.signal,
      });
      const payload = await response.json() as { success: boolean; data?: { answer: string }; message?: string };
      if (!response.ok || !payload.success || !payload.data) throw new Error(payload.message ?? "Không thể tóm tắt tệp.");
      if (mountedRef.current && requestRef.current === cancellation && !cancellation.signal.aborted) setAnswer(payload.data.answer);
    } catch (failure) {
      if (mountedRef.current && requestRef.current === cancellation) setError(cancellation.signal.aborted
        ? "Đã dừng đọc và tóm tắt tệp." : failure instanceof Error ? failure.message : "Không thể tóm tắt tệp.");
    } finally {
      if (requestRef.current === cancellation) {
        requestRef.current = null; busyRef.current = false;
        if (mountedRef.current) setPending(false);
      }
    }
  }

  return (
    <section aria-labelledby={titleId}
      className="mt-2 w-full min-w-0 overflow-hidden rounded-lg border border-brand-200 bg-white text-zinc-900 whitespace-normal dark:border-brand-800 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800">
        <div className="min-w-0">
          <h2 id={titleId} className="flex items-center gap-2 text-base font-semibold"><Sparkles className="h-4 w-4 text-brand-600" aria-hidden="true" /> Tóm tắt bằng AI</h2>
        </div>
        <button type="button" onClick={closeDialog} aria-label="Đóng bản tóm tắt" title="Đóng" className="rounded-lg p-2 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-zinc-800"><X className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      <div className="p-3 text-left text-sm" aria-live="polite" aria-busy={pending}>
        <p className="mb-2 text-xs leading-5 text-zinc-500">Chỉ bạn thấy bản tóm tắt này. Nội dung tệp được gửi tới model đã chọn.</p>
        {!answer && !pending && !error && <p className="text-sm text-zinc-600 dark:text-zinc-300">AI sẽ đọc nội dung chính, số tiền, mốc thời gian và điểm cần kiểm tra trong tài liệu nghiệp vụ. PDF scan và ảnh được nhận dạng chữ bằng OCR local tiếng Việt/Anh; hãy đối chiếu số liệu với bản gốc.</p>}
        {pending && <p className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" /> Đang đọc và tóm tắt tệp…</p>}
        {error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>}
        {answer && <AiMarkdownMessage content={answer} />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800">
        <AiProviderSelector providers={providers} selectedProvider={selectedProvider} onSelect={selectProvider} loading={isLoadingProviders} disabled={pending} />
        {pending ? <button key="stop" type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); requestRef.current?.abort(); }}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-semibold hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:hover:bg-zinc-800">
          <Square className="h-4 w-4" aria-hidden="true" />Dừng
        </button> : !answer && <button key="summarize" type="button" onClick={() => void summarize()} disabled={isLoadingProviders || !providers.length}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50">
          <Sparkles className="h-4 w-4" aria-hidden="true" />{error ? "Thử lại" : "Tóm tắt tệp"}
        </button>}
      </div>
      {!isLoadingProviders && !providers.length && <p role="alert" className="px-4 pb-4 text-xs text-red-600">Chưa có model AI khả dụng hoặc tài khoản chưa được cấp quyền dùng AI.</p>}
    </section>
  );
}

export function AttachmentAiSummary({ attachment, children, enabled = true }: { attachment: ChatAttachmentItem; children?: ReactNode; enabled?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!enabled || !isAiDocumentSupported(attachment.originalName)) return <>{children}</>;
  return <div className="w-full min-w-0">
    {children}
    {!open && <button type="button" onClick={() => setOpen(true)} title="Tóm tắt bằng AI" aria-label={`Tóm tắt bằng AI: ${attachment.originalName}`}
      className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-white px-2 py-1 text-xs text-brand-600 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:bg-zinc-950 dark:text-brand-300 dark:hover:bg-brand-950/40">
      <Sparkles className="h-4 w-4" aria-hidden="true" />
      Tóm tắt bằng AI
    </button>}
    {open && <SummaryPanel attachment={attachment} onClose={() => setOpen(false)} />}
  </div>;
}
