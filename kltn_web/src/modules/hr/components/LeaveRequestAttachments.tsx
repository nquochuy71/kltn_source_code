"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";
import { Download, ExternalLink, FileText, Paperclip, Trash2 } from "lucide-react";
import { formatBytes } from "@/lib/storage/constants";
import type { LeaveRequestListItem } from "../leave-service";
import { canPreviewLeaveEvidence } from "../leave-evidence-display";

export function LeaveRequestAttachments({ files, actions, onRemove, disabled = false }: {
  files: LeaveRequestListItem["attachments"]; actions?: ReactNode;
  onRemove?: (file: LeaveRequestListItem["attachments"][number]) => void; disabled?: boolean;
}) {
  const [selectedId, setSelectedId] = useState(() => files.find(file => canPreviewLeaveEvidence(file.contentType))?.id ?? files[0]?.id);
  const [failedImageId, setFailedImageId] = useState<string | null>(null);
  const selected = files.find(file => file.id === selectedId) ?? files[0];
  const href = selected ? `/api/hr/leave/attachments/${encodeURIComponent(selected.id)}` : "";
  return <aside aria-label="Tài liệu đính kèm" className="min-w-0 border-t border-zinc-200 bg-zinc-50/70 p-5 lg:border-l lg:border-t-0 dark:border-zinc-800 dark:bg-zinc-900/50">
    <h2 className="flex items-center gap-2 text-base font-semibold"><Paperclip className="h-4 w-4 text-brand-600" />Tài liệu đính kèm<span className="text-sm font-normal text-zinc-500">({files.length})</span></h2>
    {actions && <div className="mt-4 space-y-2">{actions}</div>}
    {!selected ? <div className="py-12 text-center text-sm text-zinc-500"><FileText className="mx-auto mb-3 h-8 w-8 text-zinc-400" />Đơn chưa có tài liệu đính kèm.</div> : <>
      <ul className="mt-4 space-y-2">{files.map(file => <li key={file.id} className={`flex items-center gap-2 rounded-lg border ${file.id === selected.id ? "border-brand-300 bg-brand-50 dark:border-brand-800 dark:bg-brand-950" : "border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-950"}`}>
        <button type="button" aria-pressed={file.id === selected.id} onClick={() => setSelectedId(file.id)} className="flex min-w-0 flex-1 items-start gap-2 rounded-lg p-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /><span className="min-w-0"><span className="block break-all font-medium">{file.originalName}</span><span className="mt-0.5 block text-xs text-zinc-500">{formatBytes(file.size)}</span></span>
        </button><a href={`/api/hr/leave/attachments/${encodeURIComponent(file.id)}`} download title={`Tải ${file.originalName}`} aria-label={`Tải ${file.originalName}`} className="mr-2 rounded-lg p-2 text-brand-600 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-brand-900"><Download className="h-4 w-4" /></a>
        {onRemove && <button type="button" disabled={disabled} onClick={() => onRemove(file)} title={`Xóa ${file.originalName}`} aria-label={`Xóa ${file.originalName}`} className="mr-2 rounded-lg p-2 text-red-600 hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50 dark:hover:bg-red-950"><Trash2 className="h-4 w-4" /></button>}
      </li>)}</ul>
      {canPreviewLeaveEvidence(selected.contentType) && <a href={`${href}?preview=1`} target="_blank" rel="noopener noreferrer" className="my-4 inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:underline focus-visible:outline-brand-500"><ExternalLink className="h-4 w-4" />Mở trong tab mới</a>}
      {selected.contentType === "application/pdf" ? <iframe key={selected.id} src={`${href}?preview=1`} title={`Xem ${selected.originalName}`} className="min-h-96 h-[65vh] w-full rounded-lg border border-zinc-200 bg-white dark:border-zinc-700" />
        : selected.contentType.startsWith("image/") && canPreviewLeaveEvidence(selected.contentType) && failedImageId !== selected.id ? <div className="relative min-h-96 w-full rounded-lg border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-950"><Image src={`${href}?preview=1`} alt={selected.originalName} unoptimized fill sizes="(min-width: 1024px) 40vw, 100vw" className="object-contain" onError={() => setFailedImageId(selected.id)} /></div>
          : <div className="mt-4 rounded-lg border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700"><p>{failedImageId === selected.id ? "Chưa tải được ảnh. Bạn có thể tải tệp về hoặc tải lại trang." : "Tải tệp về để xem nội dung."}</p><a href={href} download className="mt-3 inline-flex items-center gap-1.5 font-semibold text-brand-600 hover:underline focus-visible:outline-brand-500"><Download className="h-4 w-4" />Tải xuống</a></div>}
    </>}
  </aside>;
}
