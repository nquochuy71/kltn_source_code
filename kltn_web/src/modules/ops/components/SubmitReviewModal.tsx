"use client";

import { useRef, useState, useTransition } from "react";
import { FileUp, FileText, Link2, Loader2, Plus, Send, X } from "lucide-react";
import { toast } from "sonner";
import { addTaskDeliverableLinkAction, uploadTaskDeliverableFileAction } from "@/modules/tasks/deliverables-actions";
import { submitForReviewAction } from "../actions";

type LinkRow = { key: string; title: string; url: string };
const blankLink = (): LinkRow => ({ key: crypto.randomUUID(), title: "", url: "" });
const inputClass = "w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-700 dark:bg-zinc-900";
const removeClass = "shrink-0 rounded-lg p-2 text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30";

export function SubmitReviewModal({ taskId, taskTitle, onClose, onSubmitted }: { taskId: string; taskTitle: string; onClose: () => void; onSubmitted: () => void }) {
  const [pending, startTransition] = useTransition();
  const [files, setFiles] = useState<{ key: string; file: File }[]>([]);
  const [links, setLinks] = useState<LinkRow[]>(() => [blankLink()]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const saved = useRef(new Map<string, string>());
  const busy = useRef(false);
  const activeLinks = links.filter(row => row.title.trim() || row.url.trim());
  const count = files.length + activeLinks.length;

  const submit = () => {
    if (busy.current) return;
    setError("");
    if (!count) { setError("Chọn ít nhất một file hoặc nhập một liên kết."); return; }
    for (const [index, row] of links.entries()) {
      if (!row.title.trim() && !row.url.trim()) continue;
      if (!row.title.trim()) { setError(`Liên kết ${index + 1}: vui lòng nhập tên tài liệu.`); return; }
      try {
        if (!["http:", "https:"].includes(new URL(row.url.trim()).protocol)) throw new Error();
      } catch { setError(`Liên kết ${index + 1}: nhập URL đầy đủ bắt đầu bằng https:// hoặc http://.`); return; }
    }
    busy.current = true;
    startTransition(async () => {
      try {
        const ids: string[] = [];
        for (const [index, row] of files.entries()) {
          setProgress(`Đang tải file ${index + 1}/${files.length}…`);
          let id = saved.current.get(row.key);
          if (!id) {
            const result = await uploadTaskDeliverableFileAction(taskId, row.file, row.file.name);
            if (!result.success || !result.data) throw new Error(result.error || "Không thể tải file");
            id = result.data.id;
            saved.current.set(row.key, id);
          }
          ids.push(id);
        }
        for (const row of activeLinks) {
          setProgress("Đang lưu liên kết…");
          const key = JSON.stringify([row.key, row.title.trim(), row.url.trim()]);
          let id = saved.current.get(key);
          if (!id) {
            const result = await addTaskDeliverableLinkAction(taskId, row.url.trim(), row.title.trim());
            if (!result.success || !result.data) throw new Error(result.error || "Không thể lưu liên kết");
            id = result.data.id;
            saved.current.set(key, id);
          }
          ids.push(id);
        }
        setProgress("Đang gửi kiểm duyệt…");
        const result = await submitForReviewAction(taskId, ids, note);
        if (!result.success) throw new Error(result.error || "Không thể gửi hồ sơ");
        toast.success("Đã nộp hồ sơ, công việc chuyển sang Chờ duyệt QC");
        onSubmitted();
      } catch (err) { setError(err instanceof Error ? err.message : "Không thể gửi hồ sơ. Vui lòng thử lại."); }
      finally { busy.current = false; setProgress(""); }
    });
  };

  return <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-3 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="qc-submit-title">
    <form onSubmit={event => { event.preventDefault(); submit(); }} className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
      <header className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-100 p-5 dark:border-zinc-800">
        <div className="min-w-0"><h2 id="qc-submit-title" className="text-base font-bold text-zinc-900 dark:text-white">Nộp hồ sơ QC</h2><p className="mt-1 break-words text-xs text-zinc-500">{taskTitle}</p></div>
        <button type="button" disabled={pending} onClick={onClose} aria-label="Đóng form nộp hồ sơ" className={removeClass}><X className="h-4 w-4" /></button>
      </header>
      <fieldset disabled={pending} className="min-h-0 space-y-5 overflow-y-auto p-5 disabled:opacity-70">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100"><FileUp className="h-4 w-4 text-brand-500" /> File minh chứng</h3><button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/30 dark:text-brand-300"><Plus className="h-4 w-4" /> Upfile</button></div>
          <input ref={fileInput} type="file" multiple accept=".pdf,.xml,.xlsx,.xls,.docx,.doc,.zip,.rar,.png,.jpg,.jpeg" className="sr-only" aria-label="Chọn file minh chứng" onChange={event => {
            const selected = Array.from(event.target.files ?? []);
            const invalid = selected.find(file => !file.size || file.size > 25 * 1024 * 1024);
            if (invalid) setError(`File “${invalid.name}” phải có nội dung và không vượt quá 25 MB.`);
            else { setError(""); setFiles(rows => [...rows, ...selected.filter(file => !rows.some(row => row.file.name === file.name && row.file.size === file.size && row.file.lastModified === file.lastModified)).map(file => ({ key: crypto.randomUUID(), file }))]); }
            event.target.value = "";
          }} />
          {files.length ? <ul className="space-y-2">{files.map(row => <li key={row.key} className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900"><FileText className="h-4 w-4 shrink-0 text-brand-500" /><div className="min-w-0 flex-1"><p title={row.file.name} className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-100">{row.file.name}</p><p className="text-[11px] text-zinc-500">{(row.file.size / 1024 / 1024).toFixed(2)} MB</p></div><button type="button" onClick={() => setFiles(rows => rows.filter(item => item.key !== row.key))} aria-label={`Bỏ file ${row.file.name}`} className={removeClass}><X className="h-4 w-4" /></button></li>)}</ul> : <p className="rounded-xl border border-dashed border-zinc-300 p-4 text-center text-xs text-zinc-500 dark:border-zinc-700">Chọn một hoặc nhiều file bằng Upfile.</p>}
          <p className="text-[11px] text-zinc-500">PDF, XML, Excel, Word, ZIP, RAR hoặc ảnh · Tối đa 25 MB/file.</p>
        </section>
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100"><Link2 className="h-4 w-4 text-brand-500" /> Liên kết minh chứng</h3><button type="button" onClick={() => setLinks(rows => [...rows, blankLink()])} className="inline-flex items-center gap-1 rounded-lg p-2 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/30"><Plus className="h-4 w-4" /> Thêm dòng</button></div>
          {links.map((row, index) => <div key={row.key} className="flex items-start gap-2"><div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2"><input aria-label={`Tên liên kết ${index + 1}`} value={row.title} maxLength={200} onChange={event => setLinks(rows => rows.map(item => item.key === row.key ? { ...item, title: event.target.value } : item))} placeholder="Tên tài liệu" className={inputClass} /><input aria-label={`URL liên kết ${index + 1}`} value={row.url} onChange={event => setLinks(rows => rows.map(item => item.key === row.key ? { ...item, url: event.target.value } : item))} placeholder="https://…" inputMode="url" className={inputClass} /></div><button type="button" aria-label={`Bỏ liên kết ${index + 1}`} onClick={() => setLinks(rows => rows.length === 1 ? [blankLink()] : rows.filter(item => item.key !== row.key))} className={removeClass}><X className="h-4 w-4" /></button></div>)}
        </section>
        <div><label htmlFor="qc-note" className="mb-2 block text-sm font-semibold text-zinc-800 dark:text-zinc-100">Ghi chú <span className="font-normal text-zinc-500">(không bắt buộc)</span></label><textarea id="qc-note" value={note} onChange={event => setNote(event.target.value)} rows={3} placeholder="Nội dung cần lưu ý khi kiểm duyệt…" className={inputClass} /></div>
      </fieldset>
      <footer className="shrink-0 space-y-3 border-t border-zinc-100 p-5 dark:border-zinc-800">
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
        <p aria-live="polite" className="text-xs text-zinc-500">{pending ? progress || "Đang xử lý…" : `${files.length} file · ${activeLinks.length} liên kết. Hồ sơ được khóa sau khi gửi duyệt.`}</p>
        <div className="flex justify-end gap-2"><button type="button" disabled={pending} onClick={onClose} className="rounded-lg border border-zinc-200 px-4 py-2 text-sm font-semibold text-zinc-600 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900">Hủy</button><button type="submit" disabled={pending || !count} className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{pending ? "Đang gửi…" : "Gửi kiểm duyệt"}</button></div>
      </footer>
    </form>
  </div>;
}
