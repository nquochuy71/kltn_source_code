"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CalendarPlus, Check, LoaderCircle, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { allocationContextAction, allocationCreateAction, allocationDecisionAction, allocationDetailAction, allocationDetailsUpdateAction } from "../leave-allocation-actions";
import { leaveActionData, leaveErrorMessage, uncertainLeaveResult, WebLeaveError } from "../leave-web-client";
import { AllocationForm, AllocationStatus, allocationButton, type AllocationContext, type AllocationDetail, type AllocationFormValue } from "./LeaveAllocationForm";
import { LeaveDialog } from "./LeaveDialog";
import { useLeaveListCache } from "./LeaveListSession";

const back = "/nghi-phep/cap-phep";
function requestId() { return `allocation_${Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("")}`; }

export function LeaveAllocationRecord({ id }: { id?: string }) {
  const confirm = useConfirm();
  const cache = useLeaveListCache();
  const router = useRouter(), alive = useRef(true), mutation = useRef(false);
  const [submissionId] = useState(requestId), [reload, setReload] = useState(0), [dirty, setDirty] = useState(false);
  const [snapshot, setSnapshot] = useState<{ key: string; context: AllocationContext; record: AllocationDetail | null } | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: string } | null>(null), [error, setError] = useState("");
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [decision, setDecision] = useState<"APPROVED" | "REFUSED" | null>(null);
  const key = JSON.stringify([id, reload]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    Promise.all([allocationContextAction(), id ? allocationDetailAction(id) : Promise.resolve(null)]).then(([context, result]) => {
      if (!active) return;
      setSnapshot({ key, context: leaveActionData(context), record: result ? leaveActionData(result) : null }); setFailure(null); setError(""); setUncertain(false);
    }).catch(cause => { if (active) setFailure({ key, error: leaveErrorMessage(cause) }); });
    return () => { active = false; };
  }, [id, key]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty, busy]);
  const current = snapshot?.key === key ? snapshot : null, record = current?.record;
  const loading = !current && failure?.key !== key;
  const refresh = () => { setDirty(false); setReload(value => value + 1); };
  const requestRefresh = async () => {
    if (dirty && !await confirm({ title: "Bỏ thay đổi chưa lưu?", description: "Tải lại sẽ thay thế nội dung đang sửa bằng dữ liệu mới nhất.", confirmLabel: "Tải lại", variant: "warning" })) return;
    refresh();
  };
  const save = async (value: AllocationFormValue) => {
    if (!current || mutation.current || uncertain || record && !record.canEdit && !record.canEditDetails) return;
    mutation.current = true; setBusy(true); setError("");
    try {
      if (record?.canEditDetails && !record.canEdit) {
        leaveActionData(await allocationDetailsUpdateAction({ id: record.id, revision: record.revision, name: value.name,
          days: value.days, startDate: value.startDate, endDate: value.endDate }));
        cache.invalidate();
      } else {
        const result = leaveActionData(await allocationCreateAction({ ...value, requestId: submissionId,
          ...(record ? { allocationId: record.id, revision: record.revision } : {}) }));
        cache.invalidate();
        if (!alive.current) return;
        if (!record) { toast.success("Đã lưu khoản cấp phép."); router.push(result.ids.length === 1 ? `${back}/${encodeURIComponent(result.ids[0])}` : back); return; }
      }
      if (alive.current) { toast.success("Đã lưu thay đổi khoản cấp phép."); refresh(); }
    } catch (cause) { if (alive.current) { setError(leaveErrorMessage(cause)); setUncertain(uncertainLeaveResult(cause) || cause instanceof WebLeaveError && ["FORBIDDEN", "UNAUTHORIZED"].includes(cause.code)); } }
    finally { mutation.current = false; if (alive.current) setBusy(false); }
  };
  const allowedTypes = current?.context.types.filter(type => current.context.manage || type.employeeRequests) ?? [];
  return <div className="space-y-4">
    <Link href={back} onClick={event => {
      if (busy) { event.preventDefault(); return; }
      if (!dirty) return;
      event.preventDefault();
      void confirm({ title: "Bỏ thay đổi chưa lưu?", confirmLabel: "Bỏ thay đổi", variant: "warning" }).then(accepted => { if (accepted) router.push(back); });
    }} className={`inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-brand-600 focus-visible:outline-brand-500 ${busy ? "pointer-events-none opacity-50" : ""}`}><ArrowLeft className="h-4 w-4" />Cấp phép</Link>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex min-w-0 items-center gap-2 text-2xl font-bold"><CalendarPlus className="h-7 w-7 shrink-0 text-brand-500" />{id ? "Chi tiết cấp phép" : "Tạo cấp phép"}</h1>
      <div className="flex flex-wrap items-center gap-2">
        {record && <AllocationStatus status={record.status} />}
        <button type="button" aria-label="Tải lại" title="Tải lại" disabled={busy || loading} onClick={() => { void requestRefresh(); }} className={`${allocationButton} h-9 w-9 border border-zinc-200 !p-0 dark:border-zinc-700`}><RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></button>
      </div>
    </div>
    {loading && <p className="flex items-center gap-2 py-8 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải thông tin cấp phép…</p>}
    {(failure?.key === key || error) && <p role="alert" className="text-sm text-red-600">{failure?.key === key ? failure.error : error}{uncertain ? " Hãy tải lại chi tiết để đối chiếu kết quả trước khi sửa tiếp." : ""}</p>}
    {current && (!record && !allowedTypes.length ? <p className="py-8 text-sm text-zinc-500">Chưa có loại ngày nghỉ cho phép bạn tạo khoản cấp.</p>
      : <AllocationForm key={`${record?.id ?? "new"}:${record?.revision ?? reload}`} context={current.context} record={record ?? undefined} busy={busy || uncertain}
        onSave={value => { void save(value); }} onCancel={() => router.push(back)} onDirtyChange={setDirty}
        actions={record?.canReview && !uncertain ? changed => <>
          {record.status === "PENDING" && <button type="button" disabled={busy || changed} title={changed ? "Lưu hoặc hủy thay đổi trước khi duyệt." : undefined} onClick={() => setDecision("APPROVED")} className={`${allocationButton} bg-brand-500 text-white hover:bg-brand-600`}><Check className="h-4 w-4" />Duyệt</button>}
          <button type="button" disabled={busy || changed} title={changed ? "Lưu hoặc hủy thay đổi trước khi xử lý khoản cấp." : undefined} onClick={() => setDecision("REFUSED")} className={`${allocationButton} text-red-600 hover:bg-red-50 dark:hover:bg-red-950`}><X className="h-4 w-4" />{record.status === "APPROVED" ? "Thu hồi" : "Từ chối"}</button>
        </> : undefined} />)}
    {decision && record && <AllocationDecision record={record} status={decision} onClose={() => { setDecision(null); refresh(); }} />}
  </div>;
}


function AllocationDecision({ record, status, onClose }: { record: AllocationDetail; status: "APPROVED" | "REFUSED"; onClose: () => void }) {
  const cache = useLeaveListCache();
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [uncertain, setUncertain] = useState(false);
  const mutation = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const title = status === "APPROVED" ? "Duyệt cấp phép" : record.status === "APPROVED" ? "Thu hồi cấp phép" : "Từ chối cấp phép";
  return <LeaveDialog title={title} onClose={onClose} busy={busy}><form onSubmit={async event => {
    event.preventDefault(); if (mutation.current || uncertain) return;
    if (status === "REFUSED" && reason.trim().length < 3) { setError("Nhập lý do ít nhất 3 ký tự."); return; }
    mutation.current = true; setBusy(true); setError("");
    try {
      const result = await allocationDecisionAction({ id: record.id, revision: record.revision, status, ...(status === "REFUSED" ? { reason: reason.trim() } : {}) });
      if (!result.success) throw new WebLeaveError(result.error, result.code);
      cache.invalidate();
      if (alive.current) { toast.success("Đã xử lý khoản cấp phép."); onClose(); }
    } catch (cause) { if (alive.current) { setError(leaveErrorMessage(cause)); setUncertain(uncertainLeaveResult(cause)); } }
    finally { mutation.current = false; if (alive.current) setBusy(false); }
  }} className="space-y-4 p-5"><p className="break-words text-sm"><strong>{record.userName}</strong> · {record.leaveTypeLabel} · {record.days.toLocaleString("vi-VN")} ngày</p><p className="break-words text-sm text-zinc-500">{record.name}</p>
    {status === "REFUSED" && <label className="block text-sm font-medium">Lý do *<textarea autoFocus required minLength={3} maxLength={2000} rows={3} disabled={busy || uncertain} value={reason} onChange={event => setReason(event.target.value)} className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-transparent p-3 text-sm dark:border-zinc-700" /></label>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={onClose} className={`${allocationButton} border border-zinc-200 dark:border-zinc-700`}>{uncertain ? "Đóng và tải lại chi tiết" : "Hủy"}</button><button type="submit" disabled={busy || uncertain} className={`${allocationButton} text-white ${status === "APPROVED" ? "bg-brand-500 hover:bg-brand-600" : "bg-red-600 hover:bg-red-700"}`}>{busy ? "Đang xử lý…" : "Xác nhận"}</button></div>
  </form></LeaveDialog>;
}
