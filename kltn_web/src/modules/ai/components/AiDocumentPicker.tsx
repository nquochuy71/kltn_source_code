"use client";

import { useRef, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { AI_DOCUMENT_ACCEPT, AI_DOCUMENT_MAX_BYTES, isAiDocumentSupported, selectedDocumentMetadata, type AiDocumentMetadata } from "../document-schema";
import { formatBytes } from "@/lib/storage/constants";

export function AiDocumentPicker({ file, onChange, disabled }: { file: File | null; onChange: (file: File | null) => void; disabled: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mb-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={inputRef} type="file" accept={AI_DOCUMENT_ACCEPT} className="sr-only" disabled={disabled} aria-label="Chọn tệp để tóm tắt bằng AI"
          onChange={(event) => {
            const next = event.target.files?.[0]; event.target.value = "";
            if (!next) return;
            if (!isAiDocumentSupported(next.name) || next.size === 0 || next.size > AI_DOCUMENT_MAX_BYTES) {
              setError("Chọn PDF, DOCX, Excel, CSV, TXT, MD hoặc ảnh PNG/JPEG; tối đa 10 MB."); return;
            }
            try { selectedDocumentMetadata(next); }
            catch { setError("Tên tệp không hợp lệ hoặc quá dài. Hãy đổi tên tệp rồi chọn lại."); return; }
            setError(null); onChange(next);
          }} />
        <button type="button" onClick={() => inputRef.current?.click()} disabled={disabled}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 py-1.5 font-medium text-zinc-700 hover:border-brand-500 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300">
          <Paperclip className="h-3.5 w-3.5" aria-hidden="true" /> Đính kèm tệp
        </button>
        {file && <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-lg bg-brand-50 px-2 py-1 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
          <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="max-w-48 truncate" title={file.name}>{file.name}</span>
          <span className="shrink-0">{formatBytes(file.size)}</span>
          <button type="button" disabled={disabled} onClick={() => { onChange(null); setError(null); }} aria-label="Bỏ tệp đính kèm" title="Bỏ tệp" className="rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>}
      </div>
      {error && <p role="alert" className="mt-1 text-red-600 dark:text-red-400">{error}</p>}
      {file && <p className="mt-1 text-[11px] text-zinc-500">Ảnh/PDF scan được OCR cục bộ; phần chữ được gửi tới model đã chọn. Nội dung trích xuất được lưu để hỏi tiếp và xóa khi bạn xóa hội thoại. Đối chiếu số tiền, ngày tháng với bản gốc.</p>}
    </div>
  );
}

export function AiDocumentBadge({ document }: { document: AiDocumentMetadata }) {
  return <div className="mb-2 flex min-w-0 items-center gap-2 border-b border-current/15 pb-2 text-xs">
    <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
    <span className="min-w-0 break-all">{document.name}</span>
    <span className="shrink-0 opacity-70">{formatBytes(document.size)}{document.pages ? ` · ${document.pages} trang` : ""}</span>
  </div>;
}
