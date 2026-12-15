"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { isoToVn } from "@/lib/date-vn";
import { formatDateTime } from "@/lib/format";
import { approveLeaveOnBehalfAction, getLeaveRequestDetailAction, decideLeaveRequestAction, changeLeaveRequestAction } from "../leave-actions";
import { LEAVE_STATUS_LABELS, leavePeriodLabel } from "../leave-display";
import { leaveRequestDetailActions } from "../leave-request-detail";
import { LEAVE_DECISION_LABELS, WebLeaveError, leaveActionData, leaveErrorMessage, needsLeaveReason, uncertainLeaveResult, type LeaveDecisionAction } from "../leave-web-client";
import { LeaveDialog } from "./LeaveDialog";
import { useLeaveListCache } from "./LeaveListSession";

type Detail = Extract<Awaited<ReturnType<typeof getLeaveRequestDetailAction>>, { success: true }>["data"];

export function LeaveRequestDialog({ id, action, reviewing, compact = false, onClose, onChanged }: {
  id: string; action?: LeaveDecisionAction; reviewing: boolean; compact?: boolean; onClose: () => void; onChanged: () => void;
}) {
  const cache = useLeaveListCache();
  const [detail, setDetail] = useState<Detail | null>(null), [error, setError] = useState("");
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [reloadKey, setReloadKey] = useState(0);
  const mutation = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    getLeaveRequestDetailAction(id).then(result => { if (active) { setDetail(leaveActionData(result)); setError(""); setUncertain(false); } })
      .catch(cause => { if (active) { setDetail(null); setError(leaveErrorMessage(cause)); } });
    return () => { active = false; };
  }, [id, reloadKey]);
  const request = detail?.request;
  const allowed = !action || (detail && (!reviewing || !detail.isOwner) && leaveRequestDetailActions(detail).includes(action));
  const directCancellation = action === "REQUEST_CANCEL" && detail?.canCancelDirectly;
  const previousReason = directCancellation && request?.status === "CANCEL_REQUESTED" ? request.cancellationReason?.trim() : undefined;
  const savedReason = previousReason && previousReason.length >= 3 ? previousReason : undefined;
  const reasonLabel = action === "APPROVE_ON_BEHALF" ? "duyệt thay" : action === "REJECTED" || action === "REJECT_CANCEL" ? "từ chối" : "rút/hủy";

  const submit = async () => {
    if (!detail || !action || !allowed || mutation.current || uncertain) return;
    const submittedReason = savedReason ?? reason.trim();
    if (needsLeaveReason(action) && submittedReason.length < 3) { setError("Vui lòng nhập lý do ít nhất 3 ký tự."); return; }
    mutation.current = true; setBusy(true); setError("");
    try {
      const decision = { requestId: id, expectedUpdatedAt: detail.updatedAt };
      const result = action === "APPROVE_ON_BEHALF"
        ? await approveLeaveOnBehalfAction({ ...decision, reason: reason.trim() })
        : action === "APPROVED" || action === "REJECTED"
          ? await decideLeaveRequestAction({ ...decision, status: action, rejectReason: action === "REJECTED" ? reason.trim() : undefined })
          : await changeLeaveRequestAction({ requestId: id, action, reason: needsLeaveReason(action) ? submittedReason : undefined });
      leaveActionData(result);
      cache.invalidate();
      if (alive.current && result.success) { toast.success(result.message); onChanged(); onClose(); }
    } catch (cause) {
      if (uncertainLeaveResult(cause)) cache.invalidate();
      if (alive.current) { setError(leaveErrorMessage(cause)); if (uncertainLeaveResult(cause) || cause instanceof WebLeaveError && ["FORBIDDEN", "UNAUTHORIZED"].includes(cause.code)) setUncertain(true); }
    } finally { mutation.current = false; if (alive.current) setBusy(false); }
  };

  const close = () => { if (uncertain || action && !allowed) onChanged(); onClose(); };
  return <LeaveDialog title={directCancellation ? "Hủy đơn" : action ? LEAVE_DECISION_LABELS[action] : "Chi tiết đơn nghỉ phép"} onClose={close} busy={busy}>
    <div className="space-y-5 p-5">
      {!request && !error ? <p className="flex items-center gap-2 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải chi tiết đơn…</p> : null}
      {request && <>
        <div><p className="font-semibold">{request.userName} <span className="ml-2 text-xs font-normal text-zinc-500">{request.userCode}</span></p><p className="mt-1 text-sm text-zinc-500">{request.departmentName}{request.positionName ? ` · ${request.positionName}` : ""}</p></div>
        {compact ? <><p className="text-sm">{request.leaveTypeLabel} · {request.totalDays.toLocaleString("vi-VN")} ngày · {isoToVn(request.startDate)} – {isoToVn(request.endDate)}</p>
          {request.status === "CANCEL_REQUESTED" && request.cancellationReason && <p className="whitespace-pre-wrap break-words text-sm text-zinc-600 dark:text-zinc-300">Lý do yêu cầu hủy: {request.cancellationReason}</p>}</> : <>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <DetailField label="Loại ngày nghỉ" value={request.leaveTypeLabel} />
          <DetailField label="Trạng thái" value={LEAVE_STATUS_LABELS[request.status]} />
          <DetailField label="Thời gian" value={`${isoToVn(request.startDate)} – ${isoToVn(request.endDate)}`} />
          <DetailField label="Số ngày / hình thức" value={`${request.totalDays.toLocaleString("vi-VN")} ngày · ${leavePeriodLabel(request.period)}`} />
          <DetailField label="Ngày nộp" value={formatDateTime(request.createdAt)} />
          {request.approverName && <DetailField label={request.status === "REJECTED" ? "Người từ chối" : "Người phê duyệt"} value={request.approverName} />}
          {request.approvalMode === "BOTH" && request.firstApprovedByName && <DetailField label="Đã duyệt bước 1" value={request.firstApprovedByName} />}
          {(request.status === "PENDING" || request.status === "CANCEL_REQUESTED") && <DetailField label={request.approvalMode === "BOTH" && request.status === "PENDING" ? request.firstApprovedAt ? "Người duyệt bước 2" : "Người duyệt bước 1" : "Đang chờ duyệt"} value={[request.assignedApproverName, request.escalatedApproverName].filter(Boolean).join(" hoặc ") || "Theo phân quyền"} />}
        </dl>
        <div><p className="mb-1 text-xs font-medium text-zinc-500">Lý do</p><p className="whitespace-pre-wrap break-words text-sm">{request.reason}</p></div>
        {request.rejectReason && <p className="text-sm text-red-600">Lý do từ chối: {request.rejectReason}</p>}
        {request.cancellationReason && <p className="text-sm text-zinc-600 dark:text-zinc-300">Lý do rút/hủy: {request.cancellationReason}</p>}
        {request.cancellationRejectReason && <p className="text-sm text-red-600">Lý do từ chối hủy: {request.cancellationRejectReason}</p>}
        {request.attachments.length > 0 && <div className="space-y-2"><p className="text-sm font-medium">Tài liệu đính kèm</p>{request.attachments.map(file => <a key={file.id} href={`/api/hr/leave/attachments/${encodeURIComponent(file.id)}`} download className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-sm text-brand-600 hover:bg-brand-50 dark:border-zinc-800 dark:hover:bg-brand-950"><Paperclip className="h-4 w-4 shrink-0" /><span className="break-all">{file.originalName}</span></a>)}</div>}
        </>}
        {action && !allowed && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">Đơn đã thay đổi trạng thái hoặc bạn không còn quyền thực hiện thao tác này. Hãy đóng cửa sổ và làm mới danh sách.</p>}
        {action && allowed && <>
          {(action === "REQUEST_CANCEL" || action === "APPROVE_CANCEL") && <p className="text-sm text-zinc-500">{directCancellation ? "Đơn sẽ được hủy ngay. Hệ thống cập nhật lại số dư phép và chấm công." : "Phép và công chỉ được hoàn khi yêu cầu hủy được chấp thuận."}</p>}
          {needsLeaveReason(action) && !savedReason && <label className="block text-sm font-medium">Lý do {reasonLabel}<textarea autoFocus required rows={3} maxLength={1000} disabled={busy || uncertain} value={reason} onChange={event => setReason(event.target.value)} className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-transparent p-3 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-700" placeholder="Nhập lý do (tối thiểu 3 ký tự)" /></label>}
        </>}
      </>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <button type="button" disabled={busy} onClick={close} className="h-10 rounded-lg border border-zinc-200 px-4 text-sm dark:border-zinc-700">Đóng</button>
        {!detail || uncertain ? <button type="button" disabled={busy} onClick={() => setReloadKey(value => value + 1)} className="h-10 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white">Tải lại chi tiết</button>
          : action && allowed ? <button type="button" disabled={busy} onClick={() => { void submit(); }} className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-50 ${action === "REJECTED" || action === "REJECT_CANCEL" || action === "WITHDRAW" ? "bg-red-600 hover:bg-red-700" : "bg-brand-500 hover:bg-brand-600"}`}>{busy && <LoaderCircle className="h-4 w-4 animate-spin" />}{busy ? "Đang xử lý…" : "Xác nhận"}</button> : null}
      </div>
    </div>
  </LeaveDialog>;
}

function DetailField({ label, value }: { label: string; value: string }) {
  return <div><dt className="mb-1 text-xs text-zinc-500">{label}</dt><dd className="break-words font-medium">{value}</dd></div>;
}
