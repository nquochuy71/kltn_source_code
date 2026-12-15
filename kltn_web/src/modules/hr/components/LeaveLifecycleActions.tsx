"use client";

import { useState } from "react";
import { toast } from "sonner";
import { changeLeaveRequestAction, type LeaveRequestListItem } from "../leave-actions";
import type { ChangeLeaveRequestInput } from "../leave-service";
import { useLeaveListCache } from "./LeaveListSession";

const labels = { WITHDRAW: "Rút đơn", REQUEST_CANCEL: "Yêu cầu hủy", APPROVE_CANCEL: "Chấp thuận hủy", REJECT_CANCEL: "Từ chối hủy" };
export function LeaveLifecycleActions({ request, reviewing = false, onChanged }: { request: LeaveRequestListItem; reviewing?: boolean; onChanged: () => void }) {
  const cache = useLeaveListCache();
  const [action, setAction] = useState<ChangeLeaveRequestInput["action"] | null>(null), [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const actions: ChangeLeaveRequestInput["action"][] = reviewing ? request.status === "CANCEL_REQUESTED" ? ["APPROVE_CANCEL", "REJECT_CANCEL"] : [] : request.status === "PENDING" ? ["WITHDRAW"] : request.status === "APPROVED" ? ["REQUEST_CANCEL"] : [];
  const submit = async () => {
    if (!action || busy) return; setBusy(true); setError("");
    try {
      const result = await changeLeaveRequestAction({ requestId: request.id, action, reason });
      if (result.success) { cache.invalidate(); toast.success(result.message); setAction(null); onChanged(); }
      else setError(result.error);
    } catch { cache.invalidate(); setError("Chưa xác nhận được kết quả. Tải lại danh sách trước khi thử lại."); }
    finally { setBusy(false); }
  };
  return <div className="space-y-2 text-xs">
    {request.status === "PENDING" || request.status === "CANCEL_REQUESTED" ? <p className="text-zinc-500">Đang chờ {request.assignedApproverName || "người có thẩm quyền"}{request.escalatedApproverName ? ` hoặc ${request.escalatedApproverName}` : ""} duyệt</p> : null}
    {request.cancellationReason ? <p className="text-zinc-500">Lý do rút/hủy: {request.cancellationReason}</p> : null}
    {request.cancellationRejectReason ? <p className="text-red-600">Từ chối hủy: {request.cancellationRejectReason}</p> : null}
    {request.status === "CANCEL_REQUESTED" ? <p className="text-amber-600">Công và phép vẫn giữ đến khi được chấp thuận hủy.</p> : null}
    <div className="flex flex-wrap gap-2">{actions.map(value => <button key={value} type="button" onClick={() => { setAction(value); setReason(""); setError(""); }} className="rounded-lg border border-zinc-200 px-3 py-2 font-semibold text-brand-600 hover:bg-brand-50 dark:border-zinc-700 dark:hover:bg-zinc-900">{labels[value]}</button>)}</div>
    {action ? <div role="dialog" aria-modal="true" aria-label={labels[action]} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <h2 className="text-lg font-bold">{labels[action]}</h2>
        <p className="text-sm">{request.userName} · {request.leaveTypeLabel} · {request.totalDays} ngày</p>
        <p className="text-sm text-zinc-500">{action === "REQUEST_CANCEL" ? "Yêu cầu hủy cần được phê duyệt trước khi hoàn phép và cập nhật bảng công." : action === "APPROVE_CANCEL" ? "Hệ thống sẽ hoàn phép đúng năm và đối chiếu lại công; lịch sử đơn vẫn được giữ." : "Thao tác sẽ được ghi lại trong lịch sử xử lý."}</p>
        {action !== "APPROVE_CANCEL" ? <label className="block text-sm">Lý do<textarea autoFocus value={reason} onChange={event => setReason(event.target.value)} disabled={busy} rows={3} maxLength={1000} className="mt-2 w-full rounded-lg border border-zinc-200 bg-transparent p-3 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-700" /></label> : null}
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setAction(null)} className="rounded-lg border border-zinc-200 px-4 py-2 dark:border-zinc-700">Đóng</button><button type="button" disabled={busy || action !== "APPROVE_CANCEL" && reason.trim().length < 3} onClick={() => void submit()} className="rounded-lg bg-brand-500 px-4 py-2 font-semibold text-white hover:bg-brand-600 disabled:opacity-50">{busy ? "Đang xử lý…" : "Xác nhận"}</button></div>
      </div>
    </div> : null}
  </div>;
}
