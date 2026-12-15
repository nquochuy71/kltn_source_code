"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, ClipboardCheck, ExternalLink, FileText, Link2, Loader2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { approveGateTaskAction, getQcReviewSnapshotAction, revertTaskAction } from "../actions";

type Snapshot = Extract<Awaited<ReturnType<typeof getQcReviewSnapshotAction>>, { success: true }>["data"];

/** Shared review entry point for queues, task details and nested drawers. */
export function QcReviewButton({ taskId, onChanged }: { taskId: string; onChanged?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [returning, setReturning] = useState(false);
  const [pending, startTransition] = useTransition();

  const load = () => {
    setData(null); setError(""); setReason(""); setReturning(false);
    startTransition(async () => {
      try {
        const result = await getQcReviewSnapshotAction(taskId);
        if (result.success) setData(result.data);
        else setError(result.error);
      } catch { setError("Không thể tải hồ sơ. Vui lòng thử lại."); }
    });
  };
  const decide = (approve: boolean) => {
    if (!data || pending) return;
    if (!approve && !reason.trim()) { setError("Vui lòng ghi rõ nội dung cần chỉnh sửa."); return; }
    setError("");
    startTransition(async () => {
      try {
        const result = approve
          ? await approveGateTaskAction(taskId, reason.trim() || undefined, data.submissionId)
          : await revertTaskAction(taskId, reason.trim(), data.submissionId);
        if (!result.success) { setError(result.error || "Không thể xử lý hồ sơ"); return; }
        toast.success(approve ? "Đã duyệt hồ sơ QC" : "Đã trả hồ sơ và yêu cầu làm lại");
        setOpen(false);
        if (onChanged) onChanged();
        else router.refresh();
      } catch { setError("Không thể xử lý hồ sơ. Vui lòng thử lại."); }
    });
  };

  return <Dialog.Root open={open} onOpenChange={value => { if (pending) return; setOpen(value); if (value) load(); }}>
    <Dialog.Trigger asChild><button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-600"><ClipboardCheck className="h-4 w-4" /> Xem hồ sơ & duyệt</button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[1100] bg-black/60 backdrop-blur-xs" />
      <Dialog.Content aria-describedby="qc-review-description" className="fixed left-1/2 top-1/2 z-[1101] flex max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950" onPointerDownOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (pending) event.preventDefault(); }}>
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-100 p-5 dark:border-zinc-800"><div><Dialog.Title className="text-base font-bold text-zinc-900 dark:text-white">Kiểm duyệt hồ sơ QC</Dialog.Title><Dialog.Description id="qc-review-description" className="mt-1 text-xs text-zinc-500">Xem tài liệu của lượt nộp hiện tại trước khi quyết định.</Dialog.Description></div><Dialog.Close disabled={pending} aria-label="Đóng hồ sơ" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800"><X className="h-4 w-4" /></Dialog.Close></header>
        <div className="min-h-0 space-y-4 overflow-y-auto p-5">
          {pending && !data && <p role="status" className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải hồ sơ…</p>}
          {data && <>
            <div><h3 className="font-semibold text-zinc-900 dark:text-zinc-100">{data.title}</h3><p className="mt-1 text-xs text-zinc-500">{data.customer?.fileCode} {data.customer?.name} · Kỳ {data.period}</p></div>
            <dl className="grid gap-3 rounded-xl bg-zinc-50 p-3 text-xs sm:grid-cols-2 dark:bg-zinc-900"><div><dt className="text-zinc-500">Người nộp</dt><dd className="mt-1 font-semibold text-zinc-800 dark:text-zinc-100">{data.submittedBy}</dd></div><div><dt className="text-zinc-500">Thời điểm nộp</dt><dd className="mt-1 text-zinc-800 dark:text-zinc-100">{new Date(data.submittedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</dd></div></dl>
            <div><h4 className="mb-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">Ghi chú người nộp</h4><p className="whitespace-pre-wrap break-words text-sm text-zinc-600 dark:text-zinc-300">{data.note || "Không có ghi chú."}</p></div>
            <section><h4 className="mb-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100">Tài liệu đã nộp ({data.items.length})</h4><ul className="space-y-2">{data.items.map(item => {
              const href = item.type === "FILE" ? item.attachment ? `/api/files/${item.attachment.id}` : null : item.url && /^https?:\/\//i.test(item.url) ? item.url : null;
              return <li key={item.id} className="flex items-center gap-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">{item.type === "FILE" ? <FileText className="h-5 w-5 shrink-0 text-brand-500" /> : <Link2 className="h-5 w-5 shrink-0 text-brand-500" />}<div className="min-w-0 flex-1"><p className="break-words text-sm font-medium text-zinc-800 dark:text-zinc-100">{item.title}</p><p className="truncate text-xs text-zinc-500">{item.attachment?.originalName || item.url}</p></div>{href ? <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/30">Mở <ExternalLink className="h-3.5 w-3.5" /></a> : <span className="text-xs text-red-600">Không mở được tài liệu</span>}</li>;
            })}</ul></section>
            <div><label htmlFor={`qc-decision-${taskId}`} className="mb-2 block text-xs font-semibold text-zinc-700 dark:text-zinc-200">{returning ? "Nội dung cần làm lại (bắt buộc)" : "Nhận xét duyệt (không bắt buộc)"}</label><textarea id={`qc-decision-${taskId}`} disabled={pending} value={reason} onChange={event => setReason(event.target.value)} rows={3} className="w-full rounded-lg border border-zinc-200 bg-transparent p-3 text-sm outline-none focus:border-brand-500 dark:border-zinc-700" placeholder={returning ? "Nêu rõ sai sót và yêu cầu chỉnh sửa…" : "Nhận xét về hồ sơ…"} /></div>
          </>}
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
          {!data && !pending && error && <button type="button" onClick={load} className="text-xs font-semibold text-brand-600">Tải lại hồ sơ</button>}
        </div>
        {data && <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-zinc-100 p-4 dark:border-zinc-800">{returning ? <><button type="button" disabled={pending} onClick={() => setReturning(false)} className="rounded-lg px-3 py-2 text-sm text-zinc-500">Quay lại</button><button type="button" disabled={pending || !reason.trim()} onClick={() => decide(false)} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{pending ? "Đang xử lý…" : "Gửi yêu cầu làm lại"}</button></> : <><button type="button" disabled={pending} onClick={() => setReturning(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 disabled:opacity-50 dark:border-red-900"><RotateCcw className="h-4 w-4" /> Yêu cầu làm lại</button><button type="button" disabled={pending} onClick={() => decide(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Duyệt đạt</button></>}</footer>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
