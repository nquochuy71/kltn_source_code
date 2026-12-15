"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, History, Save, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { isoToVn } from "@/lib/date-vn";
import { ATTENDANCE_ISSUE_LABELS } from "@/modules/timekeeping/attendance-adjustment";
import {
  decideAttendanceAdjustmentAction,
  type DailyAttendanceRow,
} from "@/modules/timekeeping/timesheet-actions";

function timeInputValue(value: string | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function dateTimeLabel(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

export function AttendanceAdjustmentModal({
  date,
  row,
  onClose,
  onSaved,
}: {
  date: string;
  row: DailyAttendanceRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const confirm = useConfirm();
  const [checkIn, setCheckIn] = useState(() => timeInputValue(row.checkInTime));
  const [checkOut, setCheckOut] = useState(() => timeInputValue(row.checkOutTime));
  const [reason, setReason] = useState("");
  const [pendingDecision, setPendingDecision] = useState<"APPROVED" | "REJECTED" | null>(null);

  const submit = async (decision: "APPROVED" | "REJECTED") => {
    if (decision === "REJECTED") {
      const accepted = await confirm({
        title: "Không công nhận bản ghi chấm công",
        description: `Bản ghi ngày ${isoToVn(date)} của ${row.employeeName} sẽ không được tính công. Lịch sử GPS và selfie vẫn được giữ để đối chiếu.`,
        confirmLabel: "Không công nhận",
        cancelLabel: "Quay lại",
        variant: "danger",
      });
      if (!accepted) return;
    }

    setPendingDecision(decision);
    const result = await decideAttendanceAdjustmentAction({
      userId: row.userId,
      date,
      decision,
      checkIn: checkIn || null,
      checkOut: checkOut || null,
      reason,
    });
    if (result.success) {
      toast.success(result.message);
      onSaved();
    } else {
      toast.error(result.error);
    }
    setPendingDecision(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="attendance-adjustment-title">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-zinc-200 bg-white px-6 py-5 dark:border-zinc-800 dark:bg-zinc-950">
          <div>
            <h2 id="attendance-adjustment-title" className="flex items-center gap-2 text-xl font-bold text-zinc-900 dark:text-white">
              <Clock3 className="h-5 w-5 text-brand-500" /> Xử lý sai lệch chấm công
            </h2>
            <p className="mt-1 text-sm text-zinc-500">{row.employeeName} · {row.employeeCode} · {isoToVn(date)}</p>
          </div>
          <button type="button" onClick={onClose} disabled={pendingDecision !== null} aria-label="Đóng cửa sổ xử lý" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50 dark:hover:bg-zinc-900 dark:hover:text-zinc-200">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <section>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">Dấu hiệu cần kiểm tra</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {row.issues.length ? row.issues.map((issue) => (
                <span key={issue} className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" /> {ATTENDANCE_ISSUE_LABELS[issue]}
                </span>
              )) : <span className="text-sm text-zinc-500">Không có cảnh báo tự động; quản lý đang điều chỉnh thủ công.</span>}
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
              Giờ check-in
              <input type="time" value={checkIn} onChange={(event) => setCheckIn(event.target.value)} className="h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-800 dark:bg-zinc-950" />
            </label>
            <label className="space-y-1.5 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
              Giờ check-out
              <input type="time" value={checkOut} onChange={(event) => setCheckOut(event.target.value)} className="h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-800 dark:bg-zinc-950" />
            </label>
          </section>

          <label className="block space-y-1.5 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
            Lý do xử lý <span className="text-red-500">*</span>
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={1000} placeholder="Ví dụ: Nhân viên quên check-out, đã đối chiếu với quản lý trực tiếp..." className="w-full resize-y rounded-lg border border-zinc-200 bg-white px-3 py-2 font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-800 dark:bg-zinc-950" />
          </label>

          {row.adjustmentHistory.length > 0 && (
            <section className="rounded-lg border border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900 dark:border-zinc-800 dark:text-white">
                <History className="h-4 w-4 text-brand-500" /> Lịch sử xử lý
              </div>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {row.adjustmentHistory.map((item) => (
                  <div key={item.id} className="space-y-1 px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1 font-semibold ${item.decision === "APPROVED" ? "text-emerald-600" : "text-red-600"}`}>
                        {item.decision === "APPROVED" ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                        {item.decision === "APPROVED" ? "Đã chấp nhận" : "Không công nhận"}
                      </span>
                      <span className="text-zinc-500">{item.reviewedByName} · {dateTimeLabel(item.createdAt)}</span>
                    </div>
                    <p className="text-zinc-700 dark:text-zinc-300">{item.reason}</p>
                    <p className="text-zinc-500">Giờ điều chỉnh: {timeInputValue(item.adjustedCheckInTime) || "—"} – {timeInputValue(item.adjustedCheckOutTime) || "—"}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-3 border-t border-zinc-200 bg-white px-6 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <button type="button" onClick={onClose} disabled={pendingDecision !== null} className="h-10 rounded-lg border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900">Hủy</button>
          {row.checkInTime && (
            <button type="button" onClick={() => submit("REJECTED")} disabled={pendingDecision !== null} className="inline-flex h-10 items-center gap-2 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:hover:bg-red-950/40">
              <XCircle className="h-4 w-4" /> {pendingDecision === "REJECTED" ? "Đang xử lý..." : "Không công nhận"}
            </button>
          )}
          <button type="button" onClick={() => submit("APPROVED")} disabled={pendingDecision !== null} className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
            <Save className="h-4 w-4" /> {pendingDecision === "APPROVED" ? "Đang lưu..." : "Lưu & chấp nhận"}
          </button>
        </div>
      </div>
    </div>
  );
}
