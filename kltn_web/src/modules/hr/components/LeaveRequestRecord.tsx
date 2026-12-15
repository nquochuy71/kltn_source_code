"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { isoToVn } from "@/lib/date-vn";
import { formatDateTime } from "@/lib/format";
import { getLeaveRequestDetailAction } from "../leave-actions";
import { leavePeriodLabel } from "../leave-display";
import { leaveActionData, leaveErrorMessage, LEAVE_DECISION_LABELS, type LeaveDecisionAction } from "../leave-web-client";
import { leaveRequestDetailActions, type WebLeaveRequestDetail } from "../leave-request-detail";
import { LeaveRequestDialog } from "./LeaveRequestDialog";
import { LeaveRequestAttachments } from "./LeaveRequestAttachments";
import { LeaveRequestForm } from "./LeaveRequestForm";
import { LeaveRequestLayout, LeaveRequestStatus } from "./LeaveRequestLayout";

export function LeaveRequestRecord({ id, reviewing = false, draft = false }: { id?: string; reviewing?: boolean; draft?: boolean }) {
  return !id || draft ? <LeaveRequestForm key={id ?? "new"} draftId={id} /> : <SubmittedLeaveRequestRecord key={id} id={id} reviewing={reviewing} />;
}

function SubmittedLeaveRequestRecord({ id, reviewing }: { id: string; reviewing: boolean }) {
  const [reload, setReload] = useState(0), [action, setAction] = useState<LeaveDecisionAction | null>(null);
  const [snapshot, setSnapshot] = useState<{ key: string; detail: WebLeaveRequestDetail } | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: string } | null>(null);
  const key = JSON.stringify([id, reload]), back = reviewing ? "/hr/nghi-phep/phe-duyet" : "/hr/nghi-phep";
  useEffect(() => {
    let active = true;
    getLeaveRequestDetailAction(id).then(result => { if (active) { setSnapshot({ key, detail: leaveActionData(result) }); setFailure(null); } })
      .catch(cause => { if (active) setFailure({ key, error: leaveErrorMessage(cause) }); });
    return () => { active = false; };
  }, [id, key]);
  const detail = snapshot?.key === key ? snapshot.detail : null, request = detail?.request;
  const loading = !detail && failure?.key !== key;
  const refresh = () => setReload(value => value + 1);

  return <>
    <LeaveRequestLayout back={back} backLabel={reviewing ? "Phê duyệt đơn" : "Đơn của tôi"} actions={<>
        {detail && leaveRequestDetailActions(detail).map(value => <button key={value} type="button" disabled={action !== null} onClick={() => setAction(value)}
          className={`inline-flex min-h-9 items-center rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 ${value === "APPROVED" || value === "APPROVE_CANCEL" ? "bg-brand-500 text-white hover:bg-brand-600" : value === "REJECTED" || value === "REJECT_CANCEL" ? "border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950" : "border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"}`}>{value === "REQUEST_CANCEL" && detail.canCancelDirectly ? "Hủy đơn" : LEAVE_DECISION_LABELS[value]}</button>)}
          <button type="button" aria-label="Tải lại" title="Tải lại" disabled={loading || action !== null} onClick={refresh} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></button>
        </>} status={request && <LeaveRequestStatus status={request.status} approvalMode={request.approvalMode} firstApprovedAt={request.firstApprovedAt} />}>
      {loading && <p className="flex items-center gap-2 px-5 py-8 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải chi tiết đơn…</p>}
      {failure?.key === key && <p role="alert" className="px-5 py-6 text-sm text-red-600">{failure.error}</p>}
      {request && detail && <div className="grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-6 p-5 sm:p-6">
          <div><h2 className="break-words text-xl font-semibold">{request.userName} · {request.leaveTypeLabel}</h2><p className="mt-2 text-base font-medium text-brand-700 dark:text-brand-300">{request.totalDays.toLocaleString("vi-VN")} ngày · {isoToVn(request.startDate)} – {isoToVn(request.endDate)}</p></div>
          <dl className="space-y-4 text-sm">
            <Field label="Nhân viên"><Link href={`/profile/${encodeURIComponent(request.userId)}`} className="font-medium text-brand-600 hover:underline">{request.userName}</Link><p className="mt-1 text-xs text-zinc-500">{request.userCode}</p></Field>
            <Field label="Phòng ban">{request.departmentName}</Field>
            {request.positionName && <Field label="Vị trí">{request.positionName}</Field>}
            <Field label="Loại ngày nghỉ">{request.leaveTypeLabel}</Field>
            <Field label="Thời gian">{isoToVn(request.startDate)} – {isoToVn(request.endDate)}</Field>
            <Field label="Thời lượng">{request.totalDays.toLocaleString("vi-VN")} ngày · {leavePeriodLabel(request.period)}</Field>
            <Field label="Lý do"><p className="whitespace-pre-wrap break-words">{request.reason}</p></Field>
          </dl>
          <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800"><h3 className="mb-4 text-sm font-semibold">Thông tin xử lý</h3><dl className="space-y-4 text-sm">
            <Field label="Ngày nộp">{formatDateTime(request.createdAt)}</Field>
            {(request.status === "PENDING" || request.status === "CANCEL_REQUESTED") && <Field label="Đang chờ duyệt">{[request.assignedApproverName, request.escalatedApproverName].filter(Boolean).join(" hoặc ") || "Theo phân quyền"}</Field>}
            {request.firstApprovedByName && <Field label="Đã duyệt bước 1">{request.firstApprovedByName}<p className="mt-1 text-xs text-zinc-500">{formatDateTime(request.firstApprovedAt)}</p></Field>}
            {request.approverName && <Field label={request.status === "REJECTED" ? "Người từ chối" : "Người duyệt"}>{request.approverName}</Field>}
            {request.approvedAt && <Field label={request.status === "REJECTED" ? "Ngày từ chối" : "Ngày duyệt"}>{formatDateTime(request.approvedAt)}</Field>}
            {request.approvalMode === "NO_VALIDATION" && <Field label="Phê duyệt">Không cần phê duyệt</Field>}
            {request.escalatedAt && <Field label="Đã báo cấp trên">{formatDateTime(request.escalatedAt)}</Field>}
            {request.rejectReason && <Field label="Lý do từ chối"><p className="whitespace-pre-wrap break-words text-red-600">{request.rejectReason}</p></Field>}
            {request.cancellationReason && <Field label="Lý do rút/hủy"><p className="whitespace-pre-wrap break-words">{request.cancellationReason}</p></Field>}
            {request.cancellationRejectReason && <Field label="Từ chối hủy"><p className="whitespace-pre-wrap break-words text-red-600">{request.cancellationRejectReason}</p></Field>}
            {request.cancelledAt && <Field label="Ngày hủy">{formatDateTime(request.cancelledAt)}</Field>}
          </dl></div>
          {request.status === "CANCEL_REQUESTED" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">Công và phép được giữ đến khi yêu cầu hủy được chấp thuận.</p>}
        </div>
        <LeaveRequestAttachments key={key} files={request.attachments} />
      </div>}
    </LeaveRequestLayout>
    {action && detail && <LeaveRequestDialog key={`${id}:${action}`} id={id} action={action} reviewing={!detail.isOwner} compact onChanged={refresh} onClose={() => setAction(null)} />}
  </>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-1.5 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-4"><dt className="text-zinc-500">{label}</dt><dd className="min-w-0 break-words">{children}</dd></div>;
}
