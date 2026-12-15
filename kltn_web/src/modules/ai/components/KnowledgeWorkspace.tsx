"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertCircle, Archive, ArrowLeft, BookOpen, FileText, GitBranch, Loader2, Plus, RefreshCw, Save, Search, Square, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { erpButtonClass } from "@/components/ui/erp-button";
import { APP_UI } from "@/lib/app-ui";
import { cn } from "@/lib/utils";
import { AI_DOCUMENT_ACCEPT, AI_DOCUMENT_MAX_BYTES, isAiDocumentSupported } from "../document-schema";
import { KNOWLEDGE_MAX_BYTES, KNOWLEDGE_MAX_CHARACTERS } from "../knowledge-ingestion-schema";
import { KnowledgeIngestionPanel, type KnowledgeIngestionProgress } from "./KnowledgeIngestionPanel";

type KnowledgeStatus = "DRAFT" | "INDEXING" | "PUBLISHED" | "ARCHIVED" | "FAILED";
type SimilarDocument = { id: string; title: string; version: number; status: KnowledgeStatus; similarity: number };
type KnowledgeDocument = {
  id: string; title: string; status: KnowledgeStatus; version: number;
  sourceFileName: string | null; sourceFileSize: number | null; sourceUrl: string | null; description: string | null;
  contentText?: string; extractionWarnings: string[]; createdAt: string; updatedAt: string;
  indexedAt: string | null; createdById: string | null;
  chunkCount: number; supersedesId: string | null;
  ingestion?: KnowledgeIngestionProgress | null;
};
type KnowledgeForm = {
  title: string; description: string; contentText: string; supersedesId: string;
};
type KnowledgeListResponse = { documents: KnowledgeDocument[]; canManage: boolean; hasMore?: boolean };
type ApiEnvelope<T> = { success: boolean; data?: T; message?: string; fieldErrors?: Record<string, string[]> };

const STATUSES: Record<KnowledgeStatus, { label: string; style: string }> = {
  DRAFT: { label: "Chưa sẵn sàng", style: "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300" },
  INDEXING: { label: "Đang lập chỉ mục", style: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300" },
  PUBLISHED: { label: "Sẵn sàng tra cứu", style: "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300" },
  ARCHIVED: { label: "Đã lưu trữ", style: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300" },
  FAILED: { label: "Xử lý lỗi", style: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300" },
};
const INPUT = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

function emptyForm(): KnowledgeForm {
  return { title: "", description: "", contentText: "", supersedesId: "" };
}
function formFromDocument(document: KnowledgeDocument): KnowledgeForm {
  return { title: document.title, description: document.description ?? "", contentText: document.contentText ?? "", supersedesId: document.supersedesId ?? "" };
}
function versionForm(document: KnowledgeDocument): KnowledgeForm {
  const form = formFromDocument(document);
  if (document.sourceUrl) {
    form.description = [form.description, `Nguồn tham chiếu: ${document.sourceUrl}`].filter(Boolean).join("\n").slice(0, 2000);
  }
  return { ...form, supersedesId: document.id };
}
function formatDate(value: string | null) {
  return value ? new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value)) : "—";
}
function StatusBadge({ status }: { status: KnowledgeStatus }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", STATUSES[status].style)}>{status === "INDEXING" && <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />}{STATUSES[status].label}</span>;
}
function Field({ name, label, error, children, required }: { name: string; label: string; error?: string; children: ReactNode; required?: boolean }) {
  return <div data-field={name} className="min-w-0 space-y-1.5"><label htmlFor={`knowledge-${name}`} className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">{label}{required && <span className="text-red-600"> *</span>}</label>{children}{error && <p id={`knowledge-${name}-error`} className="text-xs text-red-600 dark:text-red-400">{error}</p>}</div>;
}
class KnowledgeRequestError extends Error {
  constructor(message: string, readonly fields?: Record<string, string[]>, readonly duplicate?: { id: string; title: string; version: number }) { super(message); }
}
async function knowledgeRequest<T>(path: string, signal: AbortSignal, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/ai/knowledge${path}`, { ...init, signal });
  const payload = await response.json() as ApiEnvelope<T> & { data?: T & { duplicate?: { id: string; title: string; version: number } } };
  if (!response.ok || !payload.success || !payload.data) throw new KnowledgeRequestError(payload.message ?? "Không thể xử lý tài liệu. Vui lòng thử lại.", payload.fieldErrors, payload.data?.duplicate);
  return payload.data;
}

export function KnowledgeWorkspace() {
  const confirm = useConfirm();
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedIds, setSelectedIds] = useState(() => new Set<string>());
  const [editorOpen, setEditorOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailFailure, setDetailFailure] = useState<{ id: string; message: string } | null>(null);
  const [selected, setSelected] = useState<KnowledgeDocument | null>(null);
  const [form, setForm] = useState<KnowledgeForm>(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [similar, setSimilar] = useState<SimilarDocument[]>([]);
  const [dirty, setDirty] = useState(false);
  const [pageDirty, setPageDirty] = useState(false);
  const [pending, setPending] = useState<"save" | "archive" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [duplicate, setDuplicate] = useState<{ id: string; title: string; version: number } | null>(null);
  const mountedRef = useRef(true);
  const listRef = useRef<AbortController | null>(null);
  const detailRef = useRef<AbortController | null>(null);
  const operationRef = useRef<AbortController | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadList = useCallback(async (query = "", status = "", offset = 0) => {
    listRef.current?.abort();
    const controller = new AbortController();
    listRef.current = controller;
    try {
      const params = new URLSearchParams({ offset: String(offset), limit: "50" });
      if (query.trim()) params.set("q", query.trim());
      if (status) params.set("status", status);
      const data = await knowledgeRequest<KnowledgeListResponse>(`?${params}`, controller.signal);
      if (!mountedRef.current || listRef.current !== controller || controller.signal.aborted) return;
      setDocuments((current) => offset ? [...current, ...data.documents.filter((document) => !current.some((existing) => existing.id === document.id))] : data.documents);
      setHasMore(data.hasMore ?? false);
      setListError(null);
    } catch (cause) {
      if (mountedRef.current && listRef.current === controller && !controller.signal.aborted) setListError(cause instanceof Error ? cause.message : "Không thể tải kho tri thức.");
    } finally {
      if (mountedRef.current && listRef.current === controller) { listRef.current = null; setLoading(false); }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    listRef.current = controller;
    knowledgeRequest<KnowledgeListResponse>("", controller.signal)
      .then((data) => {
        if (!mountedRef.current || listRef.current !== controller || controller.signal.aborted) return;
        setDocuments(data.documents);
        setHasMore(data.hasMore ?? false);
        setListError(null);
      })
      .catch((cause: unknown) => {
        if (mountedRef.current && listRef.current === controller && !controller.signal.aborted) setListError(cause instanceof Error ? cause.message : "Không thể tải kho tri thức.");
      })
      .finally(() => {
        if (mountedRef.current && listRef.current === controller) { listRef.current = null; setLoading(false); }
      });
    return () => { mountedRef.current = false; listRef.current?.abort(); detailRef.current?.abort(); operationRef.current?.abort(); };
  }, []);

  const initialSearchRef = useRef(true);
  useEffect(() => {
    if (initialSearchRef.current) { initialSearchRef.current = false; return; }
    const timer = setTimeout(() => { void loadList(search, statusFilter); }, 250);
    return () => clearTimeout(timer);
  }, [search, statusFilter, loadList]);

  function applyDocument(document: KnowledgeDocument, suggestions: SimilarDocument[]) {
    setPageDirty(false);
    setSelected(document); setForm(formFromDocument(document)); setFile(null); setDirty(false);
    setWarnings(document.extractionWarnings ?? []); setSimilar(suggestions); setFieldErrors({}); setDuplicate(null); setError(null);
  }
  async function openDocument(id: string, savedPageRefresh = false) {
    if (operationRef.current) return;
    if (!savedPageRefresh && (dirty || pageDirty) && !await confirm({ title: "Bỏ thay đổi chưa lưu?", description: "Thay đổi hiện tại sẽ không được lưu khi mở tài liệu khác.", confirmLabel: "Bỏ thay đổi", variant: "warning" })) return;
    detailRef.current?.abort();
    const controller = new AbortController(); detailRef.current = controller;
    setEditorOpen(true); setDetailLoading(true); setDetailFailure(null); setError(null);
    try {
      const data = await knowledgeRequest<{ document: KnowledgeDocument; similarDocuments: SimilarDocument[] }>(`/${encodeURIComponent(id)}`, controller.signal);
      if (mountedRef.current && detailRef.current === controller && !controller.signal.aborted) applyDocument(data.document, data.similarDocuments);
    } catch (cause) {
      if (mountedRef.current && detailRef.current === controller && !controller.signal.aborted) setDetailFailure({ id, message: cause instanceof Error ? cause.message : "Không thể mở tài liệu." });
    } finally {
      if (mountedRef.current && detailRef.current === controller) { detailRef.current = null; setDetailLoading(false); }
    }
  }
  async function newDocument() {
    if (operationRef.current) return;
    if ((dirty || pageDirty) && !await confirm({ title: "Bỏ thay đổi chưa lưu?", confirmLabel: "Bỏ thay đổi", variant: "warning" })) return;
    detailRef.current?.abort(); detailRef.current = null;
    setDetailLoading(false); setDetailFailure(null); setSelected(null); setForm(emptyForm()); setFile(null); setWarnings([]); setSimilar([]);
    setFieldErrors({}); setDuplicate(null); setError(null); setDirty(false); setPageDirty(false); setEditorOpen(true);
  }
  async function closeEditor() {
    if (operationRef.current) return;
    if ((dirty || pageDirty) && !await confirm({ title: "Bỏ thay đổi chưa lưu?", confirmLabel: "Bỏ thay đổi", variant: "warning" })) return;
    detailRef.current?.abort(); detailRef.current = null;
    setEditorOpen(false); setDetailLoading(false); setDetailFailure(null); setDirty(false); setPageDirty(false); setError(null);
  }
  function edit<Key extends keyof KnowledgeForm>(key: Key, value: KnowledgeForm[Key]) {
    setForm((current) => ({ ...current, [key]: value })); setDirty(true);
    setFieldErrors((current) => { const next = { ...current }; delete next[key]; return next; });
  }
  async function selectFile(chosen: File | null) {
    if (chosen && form.contentText.trim()) {
      const accepted = await confirm({ title: "Thay nội dung đã nhập bằng tệp?", description: "Nội dung đang nhập sẽ được thay bằng chữ trích xuất từ tệp sau khi lưu.", confirmLabel: "Chọn tệp", variant: "warning" });
      if (!accepted) { if (fileRef.current) fileRef.current.value = ""; return; }
    }
    setFile(chosen); setDirty(true);
    if (chosen) setForm((current) => ({ ...current, contentText: "" }));
    setFieldErrors((current) => ({ ...current, file: "", contentText: "" }));
  }
  function showFieldErrors(fields: Record<string, string>) {
    setFieldErrors(fields);
    const first = Object.keys(fields)[0];
    if (!first) return;
    const control = editorRef.current?.querySelector<HTMLElement>(`[data-field="${first}"] input:not([type="hidden"]), [data-field="${first}"] textarea, [data-field="${first}"] select`);
    control?.scrollIntoView({ behavior: "smooth", block: "center" }); control?.focus();
  }
  function reportError(cause: unknown, controller: AbortController) {
    if (!mountedRef.current || operationRef.current !== controller) return;
    if (controller.signal.aborted) { setError("Đã dừng xử lý. Nếu thao tác đã hoàn tất trước khi dừng, hãy tải lại danh sách để kiểm tra."); return; }
    if (cause instanceof KnowledgeRequestError) {
      const fields = Object.fromEntries(Object.entries(cause.fields ?? {}).map(([key, messages]) => [key, messages[0]]));
      const knownFields = new Set([...Object.keys(form), "file"]);
      const inlineFields = Object.fromEntries(Object.entries(fields).filter(([key]) => knownFields.has(key)));
      if (Object.keys(inlineFields).length) showFieldErrors(inlineFields);
      setDuplicate(cause.duplicate ?? null);
      setError(Object.keys(inlineFields).length && Object.keys(inlineFields).length === Object.keys(fields).length ? null : cause.message);
    } else setError(cause instanceof Error ? cause.message : "Không thể xử lý tài liệu.");
  }
  const ingestionBusy = Boolean(selected?.ingestion && ["QUEUED", "PROCESSING", "INDEXING"].includes(selected.ingestion.status));
  const editable = (!selected || selected.status === "DRAFT" || selected.status === "FAILED") && !ingestionBusy;
  const disabled = Boolean(pending) || !editable || pageDirty;
  async function saveDocument(event: FormEvent) {
    event.preventDefault();
    if (operationRef.current || detailLoading || !editable || pageDirty) return;
    const fields: Record<string, string> = {};
    if (!form.title.trim()) fields.title = "Nhập tên tài liệu.";
    if (!file && !selected?.ingestion && !form.contentText.trim()) fields.contentText = "Đính kèm tệp hoặc nhập nội dung tài liệu.";
    if (form.contentText.length > KNOWLEDGE_MAX_CHARACTERS) fields.contentText = `Nội dung tối đa ${KNOWLEDGE_MAX_CHARACTERS.toLocaleString("vi-VN")} ký tự.`;
    if (file && (!isAiDocumentSupported(file.name) || file.size > (file.name.toLowerCase().endsWith(".pdf") ? KNOWLEDGE_MAX_BYTES : AI_DOCUMENT_MAX_BYTES) || file.size === 0)) fields.file = "PDF tối đa 50 MB; các tệp khác tối đa 10 MB.";
    if (Object.keys(fields).length) { showFieldErrors(fields); return; }
    const controller = new AbortController(); operationRef.current = controller;
    setPending("save"); setError(null); setFieldErrors({}); setDuplicate(null);
    try {
      let id = selected?.id;
      if (id) {
        await knowledgeRequest(`/${encodeURIComponent(id)}`, controller.signal, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: form.title, description: form.description, ...(!selected?.ingestion ? { contentText: form.contentText } : {}) }) });
      } else {
        const body = new FormData();
        for (const [key, value] of Object.entries(form)) {
          if (value) body.set(key, value);
        }
        if (file) body.set("file", file);
        const data = await knowledgeRequest<{ documentId: string }>("", controller.signal, { method: "POST", body });
        id = data.documentId;
      }
      const data = await knowledgeRequest<{ document: KnowledgeDocument; similarDocuments: SimilarDocument[] }>(`/${encodeURIComponent(id!)}`, controller.signal);
      if (!mountedRef.current || operationRef.current !== controller || controller.signal.aborted) return;
      applyDocument(data.document, data.similarDocuments);
      if (data.document.status === "FAILED") setError("Đã lưu tài liệu nhưng xử lý chưa thành công. Bấm Lưu để thử lại.");
      else toast.success(data.document.status === "PUBLISHED" ? "Đã lưu tài liệu. AI có thể tra cứu ngay." : "Đã lưu tài liệu; AI sẽ tự sử dụng sau khi xử lý đầy đủ nội dung.");
      void loadList(search, statusFilter);
    } catch (cause) { reportError(cause, controller); }
    finally { if (mountedRef.current && operationRef.current === controller) { operationRef.current = null; setPending(null); } }
  }
  async function archiveDocument() {
    if (!selected || operationRef.current || dirty || pageDirty || selected.status === "INDEXING") return;
    const accepted = await confirm({
      title: "Lưu trữ tài liệu?",
      description: "AI sẽ ngừng tra cứu tài liệu này. Nội dung và lịch sử vẫn được giữ lại.",
      confirmLabel: "Lưu trữ", variant: "warning",
    });
    if (!accepted || !mountedRef.current || operationRef.current) return;
    const controller = new AbortController(); operationRef.current = controller;
    setPending("archive"); setError(null);
    try {
      await knowledgeRequest(`/${encodeURIComponent(selected.id)}/archive`, controller.signal, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const data = await knowledgeRequest<{ document: KnowledgeDocument; similarDocuments: SimilarDocument[] }>(`/${encodeURIComponent(selected.id)}`, controller.signal);
      if (!mountedRef.current || operationRef.current !== controller || controller.signal.aborted) return;
      applyDocument(data.document, data.similarDocuments); toast.success("Đã lưu trữ tài liệu."); void loadList(search, statusFilter);
    } catch (cause) { reportError(cause, controller); }
    finally { if (mountedRef.current && operationRef.current === controller) { operationRef.current = null; setPending(null); } }
  }
  function newVersion() {
    if (!selected || pending) return;
    setForm({ ...versionForm(selected), ...(selected.ingestion ? { contentText: "" } : {}) }); setSelected(null); setDirty(true); setFile(null);
    setWarnings([]); setSimilar([]); setFieldErrors({}); setError(null); setDuplicate(null);
  }
  const selectedDocuments = documents.filter((document) => selectedIds.has(document.id));
  const allSelected = documents.length > 0 && selectedDocuments.length === documents.length;
  const deleting = pending === "delete";

  async function deleteSelectedDocuments() {
    if (loading || !selectedDocuments.length || operationRef.current) return;
    const accepted = await confirm({
      title: `Xóa ${selectedDocuments.length} tài liệu đã chọn?`,
      description: "Tài liệu sẽ bị xóa vĩnh viễn khỏi Kho tri thức và AI sẽ ngừng tra cứu chúng.",
      confirmLabel: "Xóa tài liệu", variant: "danger",
    });
    if (!accepted || !mountedRef.current || operationRef.current) return;
    const controller = new AbortController();
    operationRef.current = controller;
    setPending("delete");
    setListError(null);
    try {
      const data = await knowledgeRequest<{ deletedIds: string[]; pendingIds: string[] }>("", controller.signal, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedDocuments.map(({ id }) => id) }),
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      const deletedIds = new Set(data.deletedIds);
      setSelectedIds((current) => new Set([...current].filter((id) => !deletedIds.has(id))));
      setDocuments((current) => current.filter(({ id }) => !deletedIds.has(id)));
      if (deletedIds.size) toast.success(`Đã xóa ${deletedIds.size} tài liệu.`);
      if (data.pendingIds.length) toast.error(`Còn ${data.pendingIds.length} tài liệu chưa xóa được tệp gốc. Lọc “Đã lưu trữ” để thử lại.`);
      setLoading(true);
      await loadList(search, statusFilter);
    } catch (cause) {
      if (mountedRef.current && !controller.signal.aborted) setListError(cause instanceof Error ? cause.message : "Không thể xóa tài liệu. Vui lòng thử lại.");
    } finally {
      if (mountedRef.current && operationRef.current === controller) { operationRef.current = null; setPending(null); }
    }
  }

  const controlProps = (name: keyof KnowledgeForm | "file") => ({ id: `knowledge-${name}`, disabled, "aria-invalid": Boolean(fieldErrors[name]), "aria-describedby": fieldErrors[name] ? `knowledge-${name}-error` : undefined, className: cn(INPUT, fieldErrors[name] && "!border-red-500 focus:!ring-red-500") });

  return <div className="min-w-0 w-full space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      {!editorOpen && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={deleting} onClick={() => void newDocument()} className={erpButtonClass()}><Plus className="h-4 w-4" aria-hidden="true" />{APP_UI.knowledgeAdd.label}</button>
        {selectedDocuments.length > 0 && <button type="button" disabled={loading || deleting} onClick={() => void deleteSelectedDocuments()} className={erpButtonClass("danger")}>
          {deleting ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
          {deleting ? "Đang xóa…" : `Xóa đã chọn (${selectedDocuments.length})`}
        </button>}
      </div>}
    </header>
    {!editorOpen ? <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" aria-label="Danh sách tài liệu">
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800">
        <div className="relative min-w-48 flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" aria-hidden="true" /><input value={search} disabled={deleting} onChange={(event) => { setSearch(event.target.value); setSelectedIds(new Set()); setLoading(true); }} placeholder="Tên tài liệu hoặc tên tệp…" aria-label="Tìm tài liệu" className={cn(INPUT, "pl-9")} /></div>
        <select value={statusFilter} disabled={deleting} onChange={(event) => { setStatusFilter(event.target.value); setSelectedIds(new Set()); setLoading(true); }} aria-label="Lọc trạng thái tài liệu" className={cn(INPUT, "w-auto")}><option value="">Tất cả trạng thái</option>{Object.entries(STATUSES).map(([status, config]) => <option key={status} value={status}>{config.label}</option>)}</select>
        <button type="button" disabled={loading || deleting} onClick={() => { setLoading(true); void loadList(search, statusFilter); }} className={erpButtonClass("secondary", "sm")}><RefreshCw className={cn("h-4 w-4", loading && "animate-spin motion-reduce:animate-none")} aria-hidden="true" /></button>
      </div>
      {listError && <p role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">{listError}</p>}
      {loading ? <div role="status" className="flex items-center justify-center gap-2 p-12 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />Đang tải kho tri thức…</div> : documents.length ? <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900"><tr>
            <th scope="col" className="w-12 px-4 py-3">
              <input type="checkbox" aria-label="Chọn tất cả tài liệu đang hiển thị" checked={allSelected} disabled={deleting}
                ref={(input) => { if (input) input.indeterminate = selectedDocuments.length > 0 && !allSelected; }}
                onChange={(event) => setSelectedIds(event.target.checked ? new Set(documents.map(({ id }) => id)) : new Set())}
                className="h-4 w-4 accent-brand-500" />
            </th>
            <th scope="col" className="px-4 py-3">Tài liệu</th><th scope="col" className="px-4 py-3">Trạng thái</th><th scope="col" className="px-4 py-3">Cập nhật</th>
          </tr></thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {documents.map((document) => <tr key={document.id} className={cn("hover:bg-brand-50/40 dark:hover:bg-brand-950/20", selectedIds.has(document.id) && "bg-brand-50/60")}>
              <td className="px-4 py-3">
                <input type="checkbox" aria-label={`Chọn tài liệu ${document.title}, phiên bản ${document.version}`} checked={selectedIds.has(document.id)} disabled={deleting}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelectedIds((current) => {
                      const next = new Set(current);
                      if (checked) next.add(document.id);
                      else next.delete(document.id);
                      return next;
                    });
                  }} className="h-4 w-4 accent-brand-500" />
              </td>
              <td className="max-w-md px-4 py-3"><button type="button" disabled={deleting} onClick={() => void openDocument(document.id)} className="block text-left font-medium text-brand-700 hover:underline focus-visible:outline-brand-500 dark:text-brand-300">{document.title}</button><p className="mt-1 text-xs text-zinc-500">v{document.version} · {document.sourceFileName || "Nội dung nhập trực tiếp"} · {document.chunkCount} đoạn</p></td>
              <td className="px-4 py-3"><StatusBadge status={document.status} /></td><td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-500">{formatDate(document.updatedAt)}</td>
            </tr>)}
          </tbody>
        </table>
      </div> : <div className="space-y-2 p-12 text-center"><FileText className="mx-auto h-8 w-8 text-zinc-400" aria-hidden="true" /><p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{search.trim() || statusFilter ? "Không có tài liệu khớp bộ lọc." : "Chưa có tài liệu trong kho tri thức."}</p><p className="text-xs text-zinc-500">Thêm quy trình hoặc tài liệu hướng dẫn; AI tự sử dụng tài liệu sau khi xử lý đầy đủ nội dung.</p></div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-4 py-3 dark:border-zinc-800"><p className="text-xs text-zinc-500">Đã tải {documents.length} tài liệu.</p>{hasMore && <button type="button" disabled={loading || deleting} onClick={() => { setLoading(true); void loadList(search, statusFilter, documents.length); }} className={erpButtonClass("secondary", "sm")}>Tải thêm tài liệu</button>}</div>
    </section> : <section ref={editorRef} className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" aria-label="Biên tập tài liệu">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3 dark:border-zinc-800">
        <button type="button" disabled={Boolean(pending)} onClick={() => void closeEditor()} className={erpButtonClass("secondary", "sm")}><ArrowLeft className="h-4 w-4" />{APP_UI.knowledgeList.label}</button>
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">{dirty ? "Có thay đổi chưa lưu" : selected ? `Phiên bản ${selected.version}` : "Tài liệu mới"}{selected && <StatusBadge status={selected.status} />}</div>
      </div>
      {detailLoading ? <div role="status" className="flex items-center justify-center gap-2 p-12 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />Đang mở tài liệu…</div> : detailFailure ? <div role="alert" className="space-y-3 p-5"><p className="text-sm text-red-600 dark:text-red-400">{detailFailure.message}</p><button type="button" onClick={() => void openDocument(detailFailure.id)} className={erpButtonClass("secondary", "sm")}><RefreshCw className="h-4 w-4" />Thử lại</button></div> : <form noValidate onSubmit={(event) => void saveDocument(event)} className="space-y-5 p-5">
        {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><div>{error}{duplicate && <button type="button" disabled={Boolean(pending)} onClick={() => { setDirty(false); void openDocument(duplicate.id); }} className="ml-2 underline">Mở “{duplicate.title}” (v{duplicate.version})</button>}</div></div>}
        {warnings.length > 0 && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300"><p className="font-medium">Cảnh báo trích xuất tài liệu:</p><ul className="mt-1 list-disc pl-5 space-y-0.5 text-xs">{warnings.map((w, idx) => <li key={idx}>{w}</li>)}</ul></div>}
        {form.supersedesId && !selected && <p className="rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm text-brand-700 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300">Đang tạo phiên bản mới. Bản hiện tại vẫn được sử dụng cho đến khi phiên bản mới được lưu và xử lý xong.</p>}
        <Field name="title" label="Tên tài liệu" required error={fieldErrors.title}><input {...controlProps("title")} maxLength={250} value={form.title} onChange={(event) => edit("title", event.target.value)} placeholder="Ví dụ: Quy trình lập hóa đơn khách hàng" /></Field>
        <Field name="description" label="Mô tả" error={fieldErrors.description}><input {...controlProps("description")} maxLength={2000} value={form.description} onChange={(event) => edit("description", event.target.value)} /></Field>
        {!selected && <Field name="file" label={APP_UI.knowledgeFile.label} error={fieldErrors.file}><input ref={fileRef} {...controlProps("file")} type="file" accept={AI_DOCUMENT_ACCEPT} onChange={(event) => void selectFile(event.target.files?.[0] ?? null)} /><div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500"><Upload className="h-3.5 w-3.5" />PDF tối đa 300 trang / 50 MB, xử lý nền; Word, bảng tính, văn bản hoặc ảnh tối đa 10 MB.{file && <button type="button" disabled={Boolean(pending)} onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ""; }} className="inline-flex items-center gap-1 text-brand-700 hover:underline"><X className="h-3 w-3" />Bỏ tệp</button>}</div></Field>}
        {selected?.sourceFileName && <p className="flex flex-wrap items-center gap-2 text-xs text-zinc-500"><FileText className="h-4 w-4" />{selected.sourceFileName}{selected.sourceFileSize ? ` · ${(selected.sourceFileSize / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} KB` : ""}</p>}
        {selected?.ingestion && <KnowledgeIngestionPanel key={`${selected.id}:${selected.status}:${selected.ingestion.status}`} documentId={selected.id} initial={selected.ingestion} chunkCount={selected.chunkCount} disabled={Boolean(pending) || dirty} readOnly={!["DRAFT", "FAILED"].includes(selected.status)} onUnsavedChange={setPageDirty} onChanged={() => { void openDocument(selected.id, true); void loadList(search, statusFilter); }} />}
        <Field name="contentText" label="Nội dung dùng cho AI tra cứu" required={!file && !selected?.ingestion} error={fieldErrors.contentText}><textarea {...controlProps("contentText")} readOnly={Boolean(selected?.ingestion)} disabled={disabled || Boolean(file)} rows={12} value={form.contentText} onChange={(event) => edit("contentText", event.target.value)} placeholder={file || selected?.ingestion ? "Nội dung đầy đủ xuất hiện sau khi đọc và kiểm tra đủ các trang." : "Nhập nội dung quy trình hoặc chọn tệp phía trên…"} className={cn(controlProps("contentText").className, "resize-y leading-relaxed")} /><p className="text-xs text-zinc-500">{form.contentText.length.toLocaleString("vi-VN")}/{KNOWLEDGE_MAX_CHARACTERS.toLocaleString("vi-VN")} ký tự. {selected?.ingestion ? "Sửa chữ tại từng trang để giữ liên kết với bản gốc." : "Kiểm tra lại nội dung trước khi lưu."}</p></Field>
        {similar.length > 0 && <div className="rounded-lg border border-amber-200 p-3 text-sm dark:border-amber-900"><p className="font-medium text-amber-700 dark:text-amber-300">Có tài liệu gần giống — không tự xóa hoặc ghi đè</p><ul className="mt-2 space-y-1">{similar.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2 text-xs"><button type="button" disabled={Boolean(pending)} onClick={() => void openDocument(item.id)} className="text-brand-700 underline dark:text-brand-300">{item.title} · v{item.version}</button><span className="text-zinc-500">{Math.round(item.similarity * 100)}% tương đồng</span><StatusBadge status={item.status} /></li>)}</ul></div>}
        {selected && <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-zinc-200 pt-3 text-xs text-zinc-500 dark:border-zinc-800"><span>Ngày tạo: {formatDate(selected.createdAt)}</span><span>Sẵn sàng từ: {formatDate(selected.indexedAt)}</span><span>Số đoạn đã lập chỉ mục: {selected.chunkCount}</span></div>}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <p className="text-xs text-zinc-500">{pageDirty ? "Trang đang có chỉnh sửa chưa lưu. Lưu nội dung trang trước khi tiếp tục." : ingestionBusy ? "Đang xử lý nền. AI tự sử dụng khi hoàn tất." : editable ? "Tài liệu dùng chung, không giới hạn thời hạn. Bấm Lưu để AI tra cứu." : selected?.status === "PUBLISHED" ? "Tạo phiên bản mới để cập nhật nội dung đang được AI sử dụng." : "Tài liệu này chỉ đọc."}</p>
          <div className="flex flex-wrap items-center gap-2">{pending ? <>
            <span role="status" className="inline-flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />{pending === "save" ? "Đang đọc và lưu tài liệu…" : "Đang lưu trữ…"}</span>
            <button key="stop" type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); operationRef.current?.abort(); }} className={erpButtonClass("secondary", "sm")}><Square className="h-4 w-4" />Dừng</button>
          </> : <>
            {editable && <button key="save" type="submit" disabled={pageDirty} className={erpButtonClass("primary", "sm")}><Save className="h-4 w-4" />{APP_UI.knowledgeSave.label}</button>}

            {selected?.status === "PUBLISHED" && <button type="button" onClick={newVersion} className={erpButtonClass("primary", "sm")}><GitBranch className="h-4 w-4" />Tạo phiên bản mới</button>}
            {selected?.status === "PUBLISHED" && <button type="button" onClick={() => void archiveDocument()} className={erpButtonClass("secondary", "sm")}><Archive className="h-4 w-4" />Lưu trữ</button>}
          </>}</div>
        </div>
      </form>}
    </section>}
  </div>;
}
