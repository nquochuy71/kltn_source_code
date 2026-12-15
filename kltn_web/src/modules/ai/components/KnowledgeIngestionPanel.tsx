"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2, RefreshCw, X } from "lucide-react";
import { erpButtonClass } from "@/components/ui/erp-button";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { KNOWLEDGE_PAGE_MAX_CHARACTERS } from "../knowledge-ingestion-schema";

type Page = { pageNumber: number; status: string; method: string | null; confidence: number | null; warnings: string[]; errorMessage: string | null };
export type KnowledgeIngestionProgress = {
  id: string; status: string; totalPages: number | null; indexCursor: number; errorMessage: string | null; updatedAt: string; pages: Page[];
};
type ProgressResponse = { ingestion: KnowledgeIngestionProgress; documentStatus: string; chunkCount: number };
type PageDetail = Page & { content: string; reviewedAt: string | null };
const ACTIVE = ["QUEUED", "PROCESSING", "INDEXING"];
const PAGE_LABEL: Record<string, string> = { QUEUED: "Chờ đọc", PROCESSING: "Đang đọc", DONE: "Đã đọc", REVIEW: "Cần kiểm tra", FAILED: "Lỗi đọc trang" };

async function request<T>(path: string, signal: AbortSignal, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, signal, cache: "no-store" });
  const body = await response.json() as { success: boolean; data?: T; message?: string };
  if (!response.ok || !body.success || !body.data) throw new Error(body.message ?? "Không thể tải tiến độ tài liệu.");
  return body.data;
}

export function KnowledgeIngestionPanel({ documentId, initial, chunkCount: initialChunkCount, disabled, readOnly, onChanged, onUnsavedChange }: {
  documentId: string; initial: KnowledgeIngestionProgress; chunkCount: number; disabled: boolean; readOnly: boolean; onChanged: () => void; onUnsavedChange: (dirty: boolean) => void;
}) {
  const confirm = useConfirm();
  const [job, setJob] = useState(initial);
  const [chunkCount, setChunkCount] = useState(initialChunkCount);
  const [page, setPage] = useState<PageDetail | null>(null);
  const [content, setContent] = useState("");
  const [confirmBlank, setConfirmBlank] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stalled, setStalled] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const changed = useRef(onChanged);
  useEffect(() => { changed.current = onChanged; }, [onChanged]);
  const base = `/api/ai/knowledge/${encodeURIComponent(documentId)}`;
  const busy = ACTIVE.includes(job.status);
  const pageDirty = Boolean(page && (content !== page.content || confirmBlank));

  useEffect(() => {
    if (!busy) return;
    let active = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await request<ProgressResponse>(`${base}/progress`, controller.signal);
        if (!active) return;
        setJob(result.ingestion); setChunkCount(result.chunkCount); setError(null);
        setStalled(Date.now() - new Date(result.ingestion.updatedAt).getTime() > 90_000);
        if (!ACTIVE.includes(result.ingestion.status)) { changed.current(); return; }
      } catch (cause) { if (active && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Mất kết nối tải tiến độ."); }
      if (active) timer = setTimeout(() => void poll(), 4_000);
    };
    timer = setTimeout(() => void poll(), 1_000);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [base, busy]);
  useEffect(() => () => operation.current?.abort(), []);

  async function openPage(pageNumber: number) {
    if (pending || operation.current) return;
    if (pageDirty && !await confirm({ title: "Bỏ chỉnh sửa trang chưa lưu?", confirmLabel: "Bỏ thay đổi", variant: "warning" })) return;
    const controller = new AbortController(); operation.current = controller;
    setPending(true); setError(null);
    try {
      const result = await request<{ page: PageDetail }>(`${base}/pages?page=${pageNumber}`, controller.signal);
      if (controller.signal.aborted) return;
      setPage(result.page); setContent(result.page.content); setConfirmBlank(false); onUnsavedChange(false);
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không thể mở trang."); }
    finally { if (!controller.signal.aborted) { operation.current = null; setPending(false); } }
  }
  async function act(body: unknown) {
    if (pending || disabled || readOnly || operation.current) return;
    if (pageDirty && typeof body === "object" && body && "action" in body && body.action === "retry"
      && !await confirm({ title: "Đọc lại và bỏ chỉnh sửa trang chưa lưu?", confirmLabel: "Đọc lại trang", variant: "warning" })) return;
    const controller = new AbortController(); operation.current = controller;
    setPending(true); setError(null);
    try {
      await request(`${base}/pages`, controller.signal, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await request<ProgressResponse>(`${base}/progress`, controller.signal);
      if (controller.signal.aborted) return;
      setJob(result.ingestion); setChunkCount(result.chunkCount); setPage(null); onUnsavedChange(false);
      changed.current();
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không lưu được kết quả kiểm tra."); }
    finally { if (!controller.signal.aborted) { operation.current = null; setPending(false); } }
  }
  async function closePage() {
    if (pageDirty && !await confirm({ title: "Bỏ chỉnh sửa trang chưa lưu?", confirmLabel: "Bỏ thay đổi", variant: "warning" })) return;
    setPage(null); onUnsavedChange(false);
  }

  const done = job.pages.filter((item) => item.status === "DONE").length;
  const review = job.pages.filter((item) => item.status === "REVIEW").length;
  const failed = job.pages.filter((item) => item.status === "FAILED").length;
  const processed = done + review + failed;
  return <section className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" aria-label="Tiến độ đọc PDF">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="inline-flex items-center gap-2 text-sm font-medium">
        {busy && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none text-brand-600" aria-hidden="true" />}
        {job.status === "INDEXING" ? `Đang lập chỉ mục: ${job.indexCursor}/${chunkCount} đoạn` : job.status === "FAILED" && !job.totalPages ? "Chưa đọc được PDF" : job.totalPages ? `Đã đọc ${processed}/${job.totalPages} trang · ${done} hoàn tất · ${review} cần kiểm tra · ${failed} lỗi` : "Đang chờ đọc thông tin PDF…"}
      </p>
      <div className="flex flex-wrap gap-2"><a href={`${base}/source`} download className={erpButtonClass("secondary", "sm")}><Download className="h-4 w-4" />Tải bản gốc</a>
        {!readOnly && !busy && (failed > 0 || job.status === "FAILED") && <button type="button" disabled={disabled || pending} onClick={() => void act({ action: "retry" })} className={erpButtonClass("secondary", "sm")}><RefreshCw className="h-4 w-4" />Thử lại trang lỗi</button>}
      </div>
    </div>
    {job.totalPages && <progress aria-label="Số trang đã đọc" value={processed} max={job.totalPages} className="h-2 w-full accent-brand-600" />}
    {busy && <p className="text-xs text-zinc-500">Xử lý nền; có thể đóng màn hình. Kết quả từng trang được lưu để tiếp tục khi máy chủ khởi động lại.</p>}
    {busy && stalled && <p role="status" className="text-xs text-amber-800 dark:text-amber-300">Chưa có tiến độ mới; bộ xử lý có thể đang bận hoặc chưa chạy. Quản trị viên kiểm tra Cron Worker, không cần nạp lại tệp.</p>}
    {job.errorMessage && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{job.errorMessage}</p>}
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    {job.pages.length > 0 && <details className="text-sm"><summary className="cursor-pointer text-brand-700 dark:text-brand-300">Xem và kiểm tra từng trang</summary>
      <div className="mt-3 max-h-64 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-zinc-50 dark:bg-zinc-900"><tr><th className="px-3 py-2">Trang</th><th className="px-3 py-2">Cách đọc</th><th className="px-3 py-2">Trạng thái</th><th className="px-3 py-2 text-right">Thao tác</th></tr></thead><tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">{job.pages.map((item) => <tr key={item.pageNumber}>
        <td className="px-3 py-2">{item.pageNumber}</td><td className="px-3 py-2">{item.method === "TEXT" ? "Lớp chữ" : item.method === "MIXED" ? "Chữ và OCR" : item.method === "OCR" ? "OCR" : "—"}{item.confidence !== null && ` · ${Math.round(item.confidence)}%`}</td>
        <td className={`px-3 py-2 ${item.status === "FAILED" ? "text-red-600 dark:text-red-400" : item.status === "REVIEW" ? "text-amber-700 dark:text-amber-300" : ""}`}>{PAGE_LABEL[item.status] ?? item.status}{item.errorMessage && <p className="mt-1 max-w-md">{item.errorMessage}</p>}</td>
        <td className="px-3 py-2 text-right">{!["QUEUED", "PROCESSING"].includes(item.status) && <button type="button" disabled={disabled || pending || busy} onClick={() => void openPage(item.pageNumber)} className={erpButtonClass("secondary", "sm")}>Xem trang</button>}</td>
      </tr>)}</tbody></table></div>
    </details>}
    {page && <div className="space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
      <div className="flex justify-between gap-3"><label htmlFor={`knowledge-page-${page.pageNumber}`} className="text-sm font-semibold">Nội dung trang {page.pageNumber}</label><button type="button" disabled={pending} onClick={() => void closePage()} aria-label="Đóng nội dung trang" className="rounded p-1 focus-visible:outline-brand-500"><X className="h-4 w-4" /></button></div>
      {page.warnings.map((warning, i) => <p key={i} className="text-xs text-amber-800 dark:text-amber-300">{warning}</p>)}
      <textarea id={`knowledge-page-${page.pageNumber}`} rows={10} readOnly={readOnly} disabled={disabled || pending} maxLength={KNOWLEDGE_PAGE_MAX_CHARACTERS} value={content} onChange={(event) => { setContent(event.target.value); onUnsavedChange(event.target.value !== page.content || confirmBlank); }} className="w-full rounded-lg border border-zinc-300 bg-transparent p-3 text-sm focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-zinc-700" />
      {!readOnly && <><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={confirmBlank} disabled={disabled || pending || Boolean(content.trim())} onChange={(event) => { setConfirmBlank(event.target.checked); onUnsavedChange(content !== page.content || event.target.checked); }} className="accent-brand-600" />Đã đối chiếu bản gốc: đây là trang trống</label>
        <div className="flex flex-wrap justify-end gap-2">{["FAILED", "REVIEW"].includes(page.status) && <button type="button" disabled={disabled || pending} onClick={() => void act({ action: "retry", pageNumber: page.pageNumber })} className={erpButtonClass("secondary", "sm")}>Đọc lại trang</button>}
          <button type="button" disabled={disabled || pending || (!content.trim() && !confirmBlank)} onClick={() => void act({ action: "review", pageNumber: page.pageNumber, content, confirmBlank })} className={erpButtonClass("primary", "sm")}>Lưu nội dung trang</button></div></>}
    </div>}
  </section>;
}
