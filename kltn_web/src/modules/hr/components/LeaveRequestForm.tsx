"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, LoaderCircle, Paperclip, RefreshCw, Save, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DateField } from "@/components/ui/date-field";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { createMyLeaveRequestAction, getLeaveFormContextAction, previewLeaveDaysAction, type CreateLeaveRequestInput } from "../leave-actions";
import { deleteLeaveDraftAction, getLeaveDraftAction, saveLeaveDraftAction, uploadLeaveEvidenceAction, removeLeaveEvidenceAction, type WebLeaveDraft } from "../leave-draft-actions";
import { leaveActionData, leaveErrorMessage, uncertainLeaveResult } from "../leave-web-client";
import { LeaveRequestAttachments } from "./LeaveRequestAttachments";
import { LeaveRequestLayout, LeaveRequestStatus } from "./LeaveRequestLayout";
import { useLeaveListCache } from "./LeaveListSession";

type Context = Extract<Awaited<ReturnType<typeof getLeaveFormContextAction>>, { success: true }>["data"];
const initialForm: CreateLeaveRequestInput = { leaveType: "ANNUAL", startDate: "", endDate: "", reason: "", period: "FULL_DAY" };
const field = "h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60 dark:border-zinc-700";
function newDraftId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `web_${Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("")}`;
}

export function LeaveRequestForm({ draftId }: { draftId?: string }) {
  const router = useRouter(), confirm = useConfirm();
  const cache = useLeaveListCache();
  const [id] = useState(() => draftId ?? newDraftId());
  const [form, setForm] = useState(initialForm);
  const [draft, setDraft] = useState<WebLeaveDraft | null>(null);
  const [context, setContext] = useState<Context | null>(null);
  const [loaded, setLoaded] = useState(false), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState(""), [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState("");
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const hasSavedDraft = useRef(Boolean(draftId)), recovering = useRef(false);
  const mutation = useRef(false), alive = useRef(true), fileInput = useRef<HTMLInputElement>(null);
  const [savedForm, setSavedForm] = useState(initialForm);
  const submittedId = useRef<string | null>(null);
  const [preview, setPreview] = useState<{ key: string; days?: number; error?: string; submissionError?: string | null } | null>(null);
  const previewKey = `${form.leaveType}:${form.startDate}:${form.endDate}:${form.period}`;
  const hasDates = Boolean(form.startDate && form.endDate);
  const previewLoading = hasDates && preview?.key !== previewKey;
  const previewError = preview?.key === previewKey ? preview.error || preview.submissionError : "";
  const previewValid = hasDates && preview?.key === previewKey && !previewError && (preview.days ?? 0) > 0;
  const selectedType = context?.leaveTypes.find(type => type.code === form.leaveType);
  const disabled = busy || !loaded || uncertain;
  const dirty = loaded && JSON.stringify(form) !== JSON.stringify(savedForm);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    Promise.all([getLeaveFormContextAction(), hasSavedDraft.current || recovering.current ? getLeaveDraftAction(id) : Promise.resolve(null)]).then(([result, saved]) => {
      if (!active) return;
      const next = leaveActionData(result);
      setContext(next);
      if (saved && !(recovering.current && !hasSavedDraft.current && !saved.success && saved.code === "NOT_FOUND")) {
        const value = leaveActionData(saved);
        if (value.submittedRequestId) { submittedId.current = value.submittedRequestId; setAlreadySubmitted(true); setLoaded(false); router.replace(`/hr/nghi-phep/${encodeURIComponent(value.submittedRequestId)}`); return; }
        hasSavedDraft.current = true;
        setDraft(value);
        const nextForm = { leaveType: value.leaveTypeCode ?? next.leaveTypes[0]?.code ?? "", startDate: value.startDate ?? "", endDate: value.endDate ?? "", period: value.period, reason: value.reason };
        setSavedForm(nextForm); setForm(nextForm);
      } else {
        setForm(current => ({ ...current, leaveType: next.leaveTypes.some(type => type.code === current.leaveType) ? current.leaveType : next.leaveTypes[0]?.code ?? "" }));
        if (!recovering.current && !hasSavedDraft.current) setSavedForm({ ...initialForm,
          leaveType: next.leaveTypes.some(type => type.code === initialForm.leaveType) ? initialForm.leaveType : next.leaveTypes[0]?.code ?? "" });
      }
      recovering.current = false; setUncertain(false); setError(""); setLoaded(true);
    }).catch(cause => { if (active) { setError(leaveErrorMessage(cause)); setLoaded(false); } });
    return () => { active = false; };
  }, [draftId, id, reloadKey, router]);

  useEffect(() => {
    if (!dirty && !busy) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty, busy]);

  useEffect(() => {
    if (!hasDates || !form.leaveType) return;
    let active = true;
    const timer = setTimeout(() => {
      previewLeaveDaysAction({ leaveType: form.leaveType, startDate: form.startDate, endDate: form.endDate, period: form.period ?? "FULL_DAY" }).then(result => {
        if (!active) return;
        if (result.success) setPreview({ key: previewKey, days: result.data.totalDays, submissionError: result.data.submissionError });
        else setPreview({ key: previewKey, error: result.error });
      }).catch(() => { if (active) setPreview({ key: previewKey, error: "Không thể tính số ngày nghỉ. Hãy chọn lại ngày hoặc thử lại." }); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [form.leaveType, form.startDate, form.endDate, form.period, hasDates, previewKey]);

  const run = async (operation: () => Promise<void>) => {
    if (mutation.current || uncertain) return;
    mutation.current = true; setBusy(true); setError(""); setNotice("");
    try { await operation(); }
    catch (cause) { if (uncertainLeaveResult(cause)) cache.invalidate(); if (alive.current) { setError(leaveErrorMessage(cause)); if (uncertainLeaveResult(cause)) { recovering.current = true; setUncertain(true); } } }
    finally { mutation.current = false; if (alive.current) setBusy(false); }
  };
  const save = async () => {
    const saved = leaveActionData(await saveLeaveDraftAction(id, { revision: draft?.revision ?? 0, leaveType: form.leaveType || null,
      startDate: form.startDate || null, endDate: form.endDate || null, period: form.period ?? "FULL_DAY", reason: form.reason }));
    cache.invalidate();
    hasSavedDraft.current = true;
    setSavedForm({ ...form });
    if (alive.current) setDraft(saved);
    return saved;
  };
  const submit = () => {
    if (disabled || !previewValid) return;
    if (!selectedType || !hasDates || form.reason.trim().length < 5) { setError("Chọn loại ngày nghỉ, ngày nghỉ và nhập lý do ít nhất 5 ký tự."); return; }
    void run(async () => {
      const result = await createMyLeaveRequestAction({ ...form, reason: form.reason.trim(), draftId: id, draftRevision: draft?.revision ?? 0 });
      if (!result.success && result.code === "VALIDATION") {
        if (alive.current) setPreview({ key: previewKey, days: preview?.days, error: result.error });
        return;
      }
      leaveActionData(result);
      cache.invalidate();
      if (alive.current && result.success) { toast.success(result.message); router.replace(`/hr/nghi-phep/${encodeURIComponent(result.data.id)}`); }
    });
  };
  const upload = (files: File[]) => {
    if (!files.length) return;
    if (files.length + (draft?.attachments.length ?? 0) > 5) { setError("Mỗi đơn được đính kèm tối đa 5 tệp."); return; }
    if (files.some(file => !file.size || file.size > 10 * 1024 * 1024)) { setError("Mỗi tệp phải có dữ liệu và không vượt quá 10 MB."); return; }
    void run(async () => {
      let saved = await save();
      for (const file of files) {
        if (!alive.current) return;
        const body = new FormData(); body.append("file", file);
        saved = leaveActionData(await uploadLeaveEvidenceAction(saved.id, saved.revision, body));
        cache.invalidate();
        if (alive.current) setDraft(saved);
      }
      if (!draftId && alive.current) router.replace(`/hr/nghi-phep/nhap/${encodeURIComponent(id)}`);
    });
  };
  const reviewerName = selectedType?.approvalMode === "TIME_OFF_OFFICER" ? selectedType.timeOffOfficerName : context?.reviewer?.name;
  const approvalMessage = selectedType?.approvalMode === "NO_VALIDATION" ? "Tự ghi nhận, không cần người duyệt."
    : reviewerName ? `Người duyệt: ${reviewerName}` : "Chưa có người duyệt hợp lệ. Vui lòng liên hệ nhân sự.";

  const requestReload = async () => {
    if (busy) return;
    if (dirty && !await confirm({ title: "Bỏ thay đổi chưa lưu?", description: "Tải lại sẽ đọc nội dung bản nháp mới nhất.", confirmLabel: "Tải lại", variant: "warning" })) return;
    setLoaded(false); setError(""); setReloadKey(value => value + 1);
  };
  const removeAttachment = async (file: { id: string; originalName: string }) => {
    if (disabled || !await confirm({ title: "Xóa tệp đính kèm", description: "Xác nhận xóa " + file.originalName + " khỏi bản nháp?", confirmLabel: "Xóa tệp", variant: "danger" })) return;
    void run(async () => {
      if (!draft) return;
      setDraft(leaveActionData(await removeLeaveEvidenceAction(file.id, draft.revision)));
      cache.invalidate();
    });
  };
  const removeDraft = async () => {
    if (disabled || !draft || !await confirm({ title: "Xóa bản nháp", description: "Bản nháp và các tệp đính kèm sẽ được xóa.", confirmLabel: "Xóa bản nháp", variant: "danger" })) return;
    void run(async () => {
      leaveActionData(await deleteLeaveDraftAction(id));
      cache.invalidate();
      if (alive.current) { toast.success("Đã xóa bản nháp."); router.push("/hr/nghi-phep"); }
    });
  };
  const button = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50";
  return <form onSubmit={event => { event.preventDefault(); submit(); }}>
    <LeaveRequestLayout title={draftId ? "Chi tiết đơn nghỉ phép" : "Tạo đơn nghỉ phép / WFH"} onBack={event => {
      if (busy) { event.preventDefault(); return; }
      if (!dirty) return;
      event.preventDefault();
      void confirm({ title: "Bỏ thay đổi chưa lưu?", confirmLabel: "Bỏ thay đổi", variant: "warning" }).then(accepted => { if (accepted) router.push("/hr/nghi-phep"); });
    }} status={<LeaveRequestStatus status="DRAFT" approvalMode={selectedType?.approvalMode} />} actions={<>
      {alreadySubmitted ? <button type="button" onClick={() => router.replace(submittedId.current ? "/hr/nghi-phep/" + encodeURIComponent(submittedId.current) : "/hr/nghi-phep")} className={button + " bg-brand-500 text-white"}>Xem đơn đã gửi</button> : uncertain || !loaded && error ? <button type="button" disabled={busy} onClick={() => { void requestReload(); }} className={button + " bg-brand-500 text-white"}>{uncertain ? "Đối chiếu kết quả" : "Thử lại"}</button> : loaded ? <>
        <button type="submit" disabled={disabled || !selectedType || !previewValid} className={button + " bg-brand-500 text-white hover:bg-brand-600"}>{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Gửi đơn</button>
        <button type="button" disabled={disabled} onClick={() => { void run(async () => {
          await save();
          if (alive.current) { setNotice("Đã lưu bản nháp."); if (!draftId) router.replace("/hr/nghi-phep/nhap/" + encodeURIComponent(id)); }
        }); }} className={button + " border border-zinc-200 dark:border-zinc-700"}><Save className="h-4 w-4" />Lưu</button>
        {draft && <button type="button" disabled={disabled} onClick={() => { void removeDraft(); }} className={button + " text-red-600 hover:bg-red-50 dark:hover:bg-red-950"}><Trash2 className="h-4 w-4" />Xóa</button>}
      </> : null}
      <button type="button" aria-label="Tải lại" title="Tải lại" disabled={busy || !loaded && !error && !alreadySubmitted} onClick={() => { void requestReload(); }} className={button + " h-9 w-9 border border-zinc-200 !p-0 dark:border-zinc-700"}><RefreshCw className={"h-4 w-4" + (!loaded && !error ? " animate-spin" : "")} /></button>
    </>}>
      {!loaded && !error && <p className="flex items-center gap-2 px-5 py-8 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải thông tin đơn…</p>}
      <div className="grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-5 p-5 sm:p-6">
          <h2 className="break-words text-xl font-semibold">{selectedType?.label || "Đơn nghỉ phép / WFH"}</h2>
          <fieldset disabled={disabled} className="space-y-4 disabled:opacity-70">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium">Loại ngày nghỉ *<select value={form.leaveType} onChange={event => setForm({ ...form, leaveType: event.target.value })} className={field}>
                {!context?.leaveTypes.length && <option value="">Chưa có loại ngày nghỉ đang dùng</option>}{context?.leaveTypes.map(type => <option key={type.code} value={type.code}>{type.label}</option>)}
              </select></label>
              <label className="space-y-1.5 text-sm font-medium">Hình thức nghỉ<select value={form.period} onChange={event => { const period = event.target.value as CreateLeaveRequestInput["period"]; setForm({ ...form, period, endDate: period === "FULL_DAY" ? form.endDate : form.startDate }); }} className={field}>
                <option value="FULL_DAY">Cả ngày</option><option value="MORNING">Buổi sáng (0,5 ngày)</option><option value="AFTERNOON">Buổi chiều (0,5 ngày)</option>
              </select></label>
            </div>
            <div className="space-y-1 text-xs text-zinc-500"><p>{approvalMessage}</p>{selectedType?.deductAnnualLeave ? <p>Khả dụng của loại này: {context?.typeBalances.find(type => type.code === selectedType.code)?.available.toLocaleString("vi-VN") ?? 0} ngày. Đơn chờ duyệt sẽ giữ phép.</p> : <p>Loại này không yêu cầu cấp phép trước.</p>}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="leave-start-date" className="mb-1.5 block text-sm font-medium">Từ ngày *</label><DateField id="leave-start-date" strictInput value={form.startDate} disabled={disabled} onChange={startDate => setForm({ ...form, startDate, endDate: form.period !== "FULL_DAY" || form.endDate < startDate ? startDate : form.endDate })} /></div>
              <div><label htmlFor="leave-end-date" className="mb-1.5 block text-sm font-medium">Đến ngày *</label><DateField id="leave-end-date" strictInput value={form.endDate} disabled={disabled || form.period !== "FULL_DAY"} onChange={endDate => setForm({ ...form, endDate })} /></div>
            </div>
            <div aria-live="polite" className="flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2.5 text-sm text-brand-700 dark:bg-brand-950 dark:text-brand-300"><CalendarDays className="h-4 w-4" />{!hasDates ? "Chọn ngày nghỉ để tính theo lịch công ty" : previewLoading ? "Đang tính số ngày nghỉ…" : preview?.days === undefined ? "Chưa thể tính số ngày nghỉ" : <span>Tổng cộng: <strong>{preview.days.toLocaleString("vi-VN")} ngày</strong></span>}</div>
            {previewError ? <p role="alert" className="text-sm text-red-600">{previewError}</p> : null}
            <label className="block text-sm font-medium">Lý do *<textarea value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} rows={4} maxLength={1000} placeholder="Nhập lý do (tối thiểu 5 ký tự)" className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-transparent p-3 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-700" /></label>
          </fieldset>
          {error && error !== previewError ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
          {notice ? <p role="status" className="text-sm text-brand-600">{notice}</p> : null}
        </div>
        <LeaveRequestAttachments files={draft?.attachments ?? []} disabled={disabled} onRemove={file => { void removeAttachment(file); }} actions={<>
          <input ref={fileInput} aria-label="Chọn tài liệu đính kèm" type="file" multiple accept=".pdf,.docx,.png,.jpg,.jpeg" className="sr-only" disabled={disabled || (draft?.attachments.length ?? 0) >= 5} onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; upload(files); }} />
          <button type="button" disabled={disabled || (draft?.attachments.length ?? 0) >= 5} onClick={() => fileInput.current?.click()} className="inline-flex h-10 items-center gap-2 rounded-lg border border-dashed border-zinc-300 px-3 text-sm hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"><Paperclip className="h-4 w-4" />Thêm tài liệu</button>
          <p className="text-xs text-zinc-500">PDF, DOCX, PNG, JPG · Tối đa 5 tệp, 10 MB/tệp.</p>
        </>} />
      </div>
    </LeaveRequestLayout>
  </form>;
}
