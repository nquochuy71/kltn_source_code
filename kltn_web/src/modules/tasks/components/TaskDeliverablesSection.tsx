"use client";

import { useRef, useState, useTransition } from "react";
import { FileImage, FileText, Link2, Lock, Paperclip, Plus, Send, Trash2, Upload, X, Loader2, CheckCircle2 } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { toast } from "sonner";
import { addTaskDeliverableLinkAction, removeTaskDeliverableAction, uploadTaskDeliverableFileAction } from "../deliverables-actions";
import { handoverTaskToCustomerAction } from "../handover-actions";
import type { TaskHandoverSnapshot } from "../handover-service";
import { SubmitReviewModal } from "@/modules/ops/components/SubmitReviewModal";

type LinkRow = { key: string; title: string; url: string };
const blankLink = (): LinkRow => ({ key: crypto.randomUUID(), title: "", url: "" });
const inputClass = "w-full rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-brand-500 dark:border-zinc-700";
const acceptedExtensions = [".pdf", ".xml", ".xlsx", ".xls", ".docx", ".doc", ".zip", ".rar", ".png", ".jpg", ".jpeg"];
const maxFileBytes = 25 * 1024 * 1024;
const imageExtension = /\.(?:png|jpe?g|gif|webp)$/i;

interface TaskDeliverablesSectionProps {
  taskId: string;
  dossier: TaskHandoverSnapshot;
  onChanged?: () => void | Promise<void>;
}

export function TaskDeliverablesSection(props: TaskDeliverablesSectionProps) {
  return <Dossier key={props.taskId} {...props} />;
}

function Dossier({ taskId, dossier, onChanged }: TaskDeliverablesSectionProps) {
  const router = useRouter();
  const data = dossier.success ? dossier.data : null;
  const supportsCustomerHandover = dossier.success && dossier.supportsCustomerHandover;
  const [actionError, setError] = useState("");
  const error = actionError || (dossier.success ? "" : dossier.error);
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<string[]>([]);
  const [files, setFiles] = useState<{ key: string; file: File }[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [links, setLinks] = useState<LinkRow[]>(() => [blankLink()]);
  const [note, setNote] = useState("");
  const [qcOpen, setQcOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const saved = useRef(new Map<string, string>());
  const busy = useRef(false);
  const refreshDossier = () => onChanged ? onChanged() : router.refresh();
  const active = data?.history.find(item => !item.invalidatedAt);
  const canAddFiles = data?.canManage && !active;
  const draftLinks = links.filter(row => row.title.trim() || row.url.trim());

  function addFiles(picked: File[]) {
    if (!picked.length || !canAddFiles || pending || busy.current) return;
    if (picked.some(file => !file.size || file.size > maxFileBytes)) {
      setError("Tệp phải có nội dung và không vượt quá 25 MB.");
      return;
    }
    const unsupported = picked.find(file => !acceptedExtensions.some(ext => file.name.toLowerCase().endsWith(ext)));
    if (unsupported) {
      setError(`Định dạng của tệp “${unsupported.name}” không được hỗ trợ.`);
      return;
    }
    setError("");
    setFiles(rows => [...rows, ...picked.map(file => ({ key: crypto.randomUUID(), file }))]);
  }

  const submit = (handover: boolean) => {
    if (busy.current || !data || (handover && !data.canSubmit)) return;
    setError("");
    if (handover && !selected.length && !files.length && !draftLinks.length) { setError("Chọn hoặc tải lên ít nhất một tài liệu để nộp bàn giao."); return; }
    for (const row of draftLinks) {
      try { if (!row.title.trim() || !["https:", "http:"].includes(new URL(row.url.trim()).protocol)) throw new Error(); }
      catch { setError("Mỗi liên kết cần tên tài liệu và URL đầy đủ bắt đầu bằng https:// hoặc http://."); return; }
    }
    busy.current = true;
    startTransition(async () => {
      try {
        const ids = [...selected];
        for (const row of files) {
          let id = saved.current.get(row.key);
          if (!id) { const result = await uploadTaskDeliverableFileAction(taskId, row.file); if (!result.success || !result.data) throw new Error(result.error || "Không thể tải file"); id = result.data.id; saved.current.set(row.key, id); }
          ids.push(id);
        }
        for (const row of draftLinks) {
          const key = JSON.stringify([row.key, row.title.trim(), row.url.trim()]);
          let id = saved.current.get(key);
          if (!id) { const result = await addTaskDeliverableLinkAction(taskId, row.url.trim(), row.title.trim()); if (!result.success || !result.data) throw new Error(result.error || "Không thể lưu liên kết"); id = result.data.id; saved.current.set(key, id); }
          ids.push(id);
        }
        if (handover) { const result = await handoverTaskToCustomerAction({ taskId, ids: [...new Set(ids)], note }); if (!result.success) throw new Error(result.error); }
        setSelected([...new Set(ids)]); setFiles([]); setLinks([blankLink()]); saved.current.clear();
        toast.success(handover ? "Đã ghi nhận hồ sơ bàn giao" : supportsCustomerHandover ? "Đã lưu hồ sơ" : "Đã lưu kết quả");
        await refreshDossier();
      } catch (err) { setError(err instanceof Error ? err.message : "Không thể lưu hồ sơ"); await refreshDossier(); }
      finally { busy.current = false; }
    });
  };

  return <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
          <Paperclip className="h-4 w-4 text-brand-500" aria-hidden="true" />
          {supportsCustomerHandover ? "Hồ sơ & sản phẩm bàn giao" : "Kết quả thực hiện"}
        </h2>
        {data && (
          <p className="mt-1 text-xs text-zinc-500">
            {supportsCustomerHandover
              ? "Chọn tài liệu và bấm Nộp bàn giao để ghi nhận hồ sơ."
              : data.isParent
                ? "Lưu tệp hoặc liên kết chứa kết quả công việc."
                : "Tài liệu kết quả của đầu việc. Hồ sơ QC được nộp và duyệt riêng."}
          </p>
        )}
      </div>
      {active && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-600"><CheckCircle2 className="h-4 w-4" /> Đã bàn giao</span>}
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error} <button type="button" onClick={() => { setError(""); void refreshDossier(); }} className="font-semibold underline">Tải lại</button></p>}
    {data && <>
      <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {data.items.map(item => {
          const isFile = item.type === "FILE";
          const fileUrl = item.attachmentId ? `/api/files/${encodeURIComponent(item.attachmentId)}` : null;
          const href = isFile ? fileUrl : item.url;
          return (
            <li key={item.id} className="flex items-center gap-2 py-3">
              {supportsCustomerHandover && data.canManage && !active && (
                <input type="checkbox" checked={selected.includes(item.id)} disabled={pending} aria-label={`Chọn bàn giao ${item.title}`}
                  onChange={event => setSelected(ids => event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))}
                  className="h-4 w-4 accent-brand-500" />
              )}
              {isFile && fileUrl && imageExtension.test(item.originalName ?? item.title) ? (
                <DeliverableImagePreview src={fileUrl} title={item.title} />
              ) : (
                <>
                  {isFile ? <FileText className="h-4 w-4 shrink-0 text-brand-500" /> : <Link2 className="h-4 w-4 shrink-0 text-brand-500" />}
                  {href ? (
                    <a className="min-w-0 flex-1 break-words text-sm text-brand-700 hover:underline dark:text-brand-300"
                      href={href} target="_blank" rel="noopener noreferrer">{item.title}</a>
                  ) : <span className="min-w-0 flex-1 break-words text-sm text-zinc-500">{item.title}</span>}
                </>
              )}
              {item.isLocked && <span title="Đã khóa theo hồ sơ"><Lock className="h-3.5 w-3.5 text-zinc-400" /></span>}
              {data.canManage && !item.isLocked && (
                <button type="button" disabled={pending} aria-label={`Xóa ${item.title}`} onClick={() => setDeleteId(item.id)}
                  className="rounded-lg p-2 text-red-600"><Trash2 className="h-4 w-4" /></button>
              )}
            </li>
          );
        })}
      </ul>
      {!data.items.length && !canAddFiles && <p className="rounded-lg border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500 dark:border-zinc-700">Chưa có tài liệu.</p>}
      {canAddFiles && <fieldset disabled={pending} className="space-y-3">
        <input
          ref={upload}
          type="file"
          multiple
          hidden
          accept={acceptedExtensions.join(",")}
          onChange={event => {
            addFiles(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }}
        />
        <div
          onDragOver={event => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = pending ? "none" : "copy";
            setDraggingFiles(!pending);
          }}
          onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
              setDraggingFiles(false);
            }
          }}
          onDrop={event => {
            event.preventDefault();
            setDraggingFiles(false);
            addFiles(Array.from(event.dataTransfer.files));
          }}
        >
          <button
            type="button"
            onClick={() => upload.current?.click()}
            className={`flex w-full cursor-pointer flex-wrap items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-4 text-center text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50 ${
              draggingFiles
                ? "border-brand-500 bg-brand-100 text-brand-800 dark:bg-brand-950/60 dark:text-brand-200"
                : "border-brand-200 text-brand-700 hover:border-brand-400 hover:bg-brand-50 dark:border-brand-800 dark:text-brand-300 dark:hover:bg-brand-950/40"
            }`}
          >
            <Upload className="pointer-events-none h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="pointer-events-none">Kéo thả tệp vào đây hoặc bấm để chọn tệp</span>
          </button>
        </div>
        {files.map(row => <div key={row.key} className="flex items-center gap-2 rounded-lg bg-zinc-50 p-2 dark:bg-zinc-900"><FileText className="h-4 w-4 shrink-0 text-brand-500" /><span className="min-w-0 flex-1 truncate text-xs">{row.file.name} · {(row.file.size / 1024 / 1024).toFixed(2)} MB</span><button type="button" aria-label={`Bỏ file ${row.file.name}`} onClick={() => setFiles(rows => rows.filter(item => item.key !== row.key))}><X className="h-4 w-4" /></button></div>)}
        {links.map((row, index) => <div key={row.key} className="flex items-start gap-2"><div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2"><input aria-label={`Tên tài liệu ${index + 1}`} maxLength={200} placeholder="Tên liên kết" value={row.title} onChange={event => setLinks(rows => rows.map(item => item.key === row.key ? { ...item, title: event.target.value } : item))} className={inputClass} /><input aria-label={`Đường dẫn ${index + 1}`} placeholder="https://…" value={row.url} inputMode="url" onChange={event => setLinks(rows => rows.map(item => item.key === row.key ? { ...item, url: event.target.value } : item))} className={inputClass} /></div><button type="button" aria-label={`Bỏ liên kết ${index + 1}`} onClick={() => setLinks(rows => rows.length === 1 ? [blankLink()] : rows.filter(item => item.key !== row.key))} className="p-2"><X className="h-4 w-4" /></button></div>)}
        <button type="button" onClick={() => setLinks(rows => [...rows, blankLink()])} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600"><Plus className="h-4 w-4" /> Thêm dòng liên kết</button>
        {supportsCustomerHandover && (
          <label className="block text-xs font-semibold">
            Ghi chú bàn giao
            <textarea value={note} maxLength={5000} onChange={event => setNote(event.target.value)} rows={2}
              placeholder="Nội dung bàn giao, kênh gửi hoặc lưu ý cho khách…" className={`${inputClass} mt-1`} />
          </label>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={pending || (!files.length && !draftLinks.length)} onClick={() => submit(false)} className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-semibold disabled:opacity-40 dark:border-zinc-700">
            {supportsCustomerHandover ? "Lưu hồ sơ" : "Lưu kết quả"}
          </button>
          {supportsCustomerHandover && (
            <button type="button" disabled={pending || !data.canSubmit} onClick={() => submit(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40">
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Nộp bàn giao
            </button>
          )}
        </div>
        {!data.isParent && data.canSubmitQc && <button type="button" onClick={() => setQcOpen(true)} className="text-xs font-semibold text-brand-600">Nộp hồ sơ QC</button>}
      </fieldset>}
      {!!data.history.length && <div className="space-y-2 border-t border-zinc-100 pt-3 dark:border-zinc-800"><h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">Lịch sử bàn giao</h3>{data.history.map(record => <div key={record.id} className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-zinc-900"><p className="font-semibold">{record.invalidatedAt ? "Cần bàn giao lại sau thay đổi" : "Đã bàn giao khách hàng"}</p><p className="mt-1 text-zinc-500">{record.by} · {new Date(record.at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}{record.recipient ? ` · Người nhận: ${record.recipient}` : ""}</p>{record.note && <p className="mt-1 whitespace-pre-wrap break-words">{record.note}</p>}<div className="mt-2 space-y-1">{record.ids.map(id => { const item = data.items.find(item => item.id === id); return item ? <a key={id} href={item.type === "FILE" ? `/api/files/${item.attachmentId}` : item.url || "#"} target="_blank" rel="noopener noreferrer" className="block text-brand-600 hover:underline">{item.title}</a> : <p key={id} className="text-zinc-500">Tài liệu không còn khả dụng</p>; })}</div></div>)}</div>}
    </>}
    <Dialog.Root open={!!deleteId} onOpenChange={open => { if (!pending && !open) setDeleteId(null); }}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-[1100] bg-black/60" /><Dialog.Content aria-describedby="delete-dossier-description" className="fixed left-1/2 top-1/2 z-[1101] w-[90vw] max-w-sm -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl bg-white p-5 shadow-xl dark:bg-zinc-950"><Dialog.Title className="font-semibold">Xóa tài liệu?</Dialog.Title><Dialog.Description id="delete-dossier-description" className="text-sm text-zinc-500">Tài liệu này sẽ bị bỏ khỏi hồ sơ công việc.</Dialog.Description><div className="flex justify-end gap-2"><Dialog.Close disabled={pending} className="rounded-lg border px-3 py-2 text-sm">Hủy</Dialog.Close><button type="button" disabled={pending} className="rounded-lg bg-red-600 px-3 py-2 text-sm text-white" onClick={() => { if (!deleteId) return; const id = deleteId; startTransition(async () => { const result = await removeTaskDeliverableAction(id); if (!result.success) setError(result.error || "Không thể xóa"); else { setSelected(ids => ids.filter(value => value !== id)); await refreshDossier(); } setDeleteId(null); }); }}>Xóa tài liệu</button></div></Dialog.Content></Dialog.Portal></Dialog.Root>
    {qcOpen && <SubmitReviewModal taskId={taskId} taskTitle="Hồ sơ đầu việc" onClose={() => setQcOpen(false)} onSubmitted={() => { setQcOpen(false); void refreshDossier(); }} />}
  </section>;
}

function DeliverableImagePreview({ src, title }: { src: string; title: string }) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);

  return (
    <Dialog.Root onOpenChange={open => { if (open) setPreviewFailed(false); }}>
      <Dialog.Trigger type="button" aria-label={`Xem ảnh ${title}`}
        className="group flex min-w-0 flex-1 cursor-zoom-in items-center gap-2 rounded-md text-left text-sm text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-brand-300">
        <span className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-brand-200 bg-brand-50 group-hover:border-brand-500 dark:border-brand-800 dark:bg-brand-950/40">
          {thumbnailFailed ? <FileImage className="h-5 w-5" aria-hidden="true" /> : (
            <Image src={src} alt="" width={64} height={48} unoptimized className="h-full w-full object-cover"
              onError={() => setThumbnailFailed(true)} />
          )}
        </span>
        <span className="min-w-0 break-words group-hover:underline">{title}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1100] bg-black/70" />
        <Dialog.Content aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[1101] w-[calc(100%-2rem)] max-w-6xl -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-3 py-2 dark:border-zinc-800 sm:px-4">
            <Dialog.Title className="min-w-0 truncate text-sm font-semibold">{title}</Dialog.Title>
            <Dialog.Close aria-label="Đóng ảnh" className="shrink-0 rounded-md p-2 text-zinc-600 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-zinc-300 dark:hover:bg-zinc-800">
              <X className="h-5 w-5" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="relative flex h-[72dvh] items-center justify-center bg-zinc-100 dark:bg-zinc-900">
            {previewFailed ? <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">Không thể mở ảnh.</p> : (
              <Image src={src} alt={title} fill unoptimized className="object-contain" onError={() => setPreviewFailed(true)} />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
