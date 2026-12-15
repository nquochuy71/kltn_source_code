"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Save } from "lucide-react";
import { DurationField } from "@/components/ui/duration-field";
import { hoursToMinutes } from "@/lib/duration";
import { getLeaveTypeOfficerOptionsAction, type SaveLeaveTypeInput } from "@/modules/timekeeping/configuration-actions";
import { LEAVE_APPROVAL_MODES, type LeaveTypeDefinition } from "../leave-type-defaults";
import { leaveActionData, leaveErrorMessage } from "../leave-web-client";

export type LeaveTypeRecord = LeaveTypeDefinition & { version: string | null };
export const leaveTypeButton = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50";
const field = "mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-500 disabled:opacity-60 dark:border-zinc-700 dark:disabled:bg-zinc-900 dark:disabled:text-zinc-400";

export function leaveTypeFormValue(record?: LeaveTypeRecord): SaveLeaveTypeInput {
  return { code: record?.code ?? "", label: record?.label ?? "", description: record?.description ?? "",
    deductAnnualLeave: record?.deductAnnualLeave ?? false, allocationApprovalRequired: record?.allocationApprovalRequired ?? true,
    employeeAllocationRequests: record?.employeeAllocationRequests ?? false, workCredit: record?.workCredit ?? 0,
    approvalMode: record?.approvalMode ?? "EMPLOYEE_APPROVER", escalationAfterHours: record?.escalationAfterHours ?? 2,
    timeOffOfficerId: record?.timeOffOfficerId ?? null, isActive: record?.isActive ?? true, displayOrder: record?.displayOrder ?? 100 };
}

export function LeaveTypeForm({ record, busy, onSave, onCancel, onDirtyChange }: {
  record?: LeaveTypeRecord; busy: boolean; onSave: (value: SaveLeaveTypeInput) => void; onCancel: () => void; onDirtyChange: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState(() => leaveTypeFormValue(record));
  const [officers, setOfficers] = useState<{ id: string; name: string }[] | null>(null);
  const [officerError, setOfficerError] = useState("");
  const fixedOfficer = form.approvalMode === "TIME_OFF_OFFICER";
  const officerReady = !fixedOfficer || Boolean(officers?.some(person => person.id === form.timeOffOfficerId));
  const dirty = JSON.stringify(form) !== JSON.stringify(leaveTypeFormValue(record));
  const lastDirty = useRef(false);
  useEffect(() => {
    if (lastDirty.current === dirty) return;
    lastDirty.current = dirty; onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!fixedOfficer || officers || officerError) return;
    let active = true;
    getLeaveTypeOfficerOptionsAction().then(result => { if (active) setOfficers(leaveActionData(result)); })
      .catch(error => { if (active) setOfficerError(leaveErrorMessage(error)); });
    return () => { active = false; };
  }, [fixedOfficer, officers, officerError]);
  const reset = () => { if (record) setForm(leaveTypeFormValue(record)); else onCancel(); };

  return <form onSubmit={event => { event.preventDefault(); if (!busy && officerReady && (!record || dirty)) onSave(form); }} className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
    <fieldset disabled={busy} className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <label className="block text-sm font-medium">Mã loại ngày nghỉ<input required disabled={Boolean(record)} minLength={2} maxLength={50} value={form.code}
          onChange={event => setForm(current => ({ ...current, code: event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") }))} placeholder="COMPENSATORY" className={`${field} font-mono`} /></label>
        <label className="block text-sm font-medium xl:col-span-2">Tên loại ngày nghỉ<input autoFocus={!record} required minLength={2} maxLength={100} value={form.label}
          onChange={event => setForm(current => ({ ...current, label: event.target.value }))} placeholder="Ví dụ: Nghỉ bù" className={field} /></label>
        <label className="block text-sm font-medium">Thứ tự<input type="number" required min={0} max={9999} value={form.displayOrder}
          onChange={event => setForm(current => ({ ...current, displayOrder: Number(event.target.value) }))} className={field} /></label>
      </div>
      <label className="block text-sm font-medium">Mô tả chính sách<input maxLength={1000} value={form.description ?? ""}
        onChange={event => setForm(current => ({ ...current, description: event.target.value }))} placeholder="Mô tả chính sách áp dụng cho loại ngày nghỉ" className={field} /></label>
      <div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" aria-describedby="leave-type-allocation-help" checked={form.deductAnnualLeave}
            onChange={event => setForm(current => ({ ...current, deductAnnualLeave: event.target.checked }))} className="h-4 w-4 accent-brand-500" />Dùng quỹ phép</label>
          <label className="flex items-center gap-2">Ngày công ghi nhận<select value={form.workCredit} onChange={event => setForm(current => ({ ...current, workCredit: Number(event.target.value) }))}
            className="h-10 rounded-lg border border-zinc-200 bg-transparent px-3 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-700">{![0, 0.5, 1].includes(form.workCredit) && <option value={form.workCredit}>{form.workCredit.toLocaleString("vi-VN")} công</option>}<option value={0}>0 công</option><option value={0.5}>0,5 công</option><option value={1}>1 công</option></select></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.isActive} onChange={event => setForm(current => ({ ...current, isActive: event.target.checked }))} className="h-4 w-4 accent-brand-500" />Đang sử dụng</label>
        </div>
        <p id="leave-type-allocation-help" className="mt-2 text-xs text-zinc-500">{form.deductAnnualLeave
          ? "Loại này xuất hiện trong mục Cấp phép. Nhân viên cần đủ số ngày đã được cấp để đăng ký nghỉ."
          : "Nhân viên có thể đăng ký loại nghỉ này khi chưa có số ngày được cấp."}</p>
      </div>
      {form.deductAnnualLeave && <fieldset className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <legend className="text-sm font-semibold">Cấp ngày vào quỹ phép</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.allocationApprovalRequired ?? true} onChange={event => setForm(current => ({ ...current, allocationApprovalRequired: event.target.checked }))} className="h-4 w-4 accent-brand-500" />Cấp phép cần phê duyệt</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.employeeAllocationRequests ?? false} onChange={event => setForm(current => ({ ...current, employeeAllocationRequests: event.target.checked }))} className="h-4 w-4 accent-brand-500" />Cho phép nhân viên đề nghị cấp thêm</label>
        </div>
      </fieldset>}
      <fieldset className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <legend className="text-sm font-semibold">Cách duyệt đơn nghỉ</legend>
        <div className="grid gap-2 text-sm">{Object.entries(LEAVE_APPROVAL_MODES).map(([mode, label]) => <label key={mode} className="flex items-center gap-2">
          <input type="radio" name="leave-approval-mode" value={mode} checked={form.approvalMode === mode} onChange={() => setForm(current => ({ ...current,
            approvalMode: mode as SaveLeaveTypeInput["approvalMode"], timeOffOfficerId: mode === "TIME_OFF_OFFICER" ? record?.timeOffOfficerId ?? null : null,
          }))} className="accent-brand-500" />{label}
        </label>)}</div>
        {fixedOfficer && <div className="mt-4 max-w-lg space-y-2">
          <label className="block text-sm font-medium">Người duyệt<select required aria-describedby="leave-type-officer-help" disabled={!officers?.length}
            value={form.timeOffOfficerId ?? ""} onChange={event => setForm(current => ({ ...current, timeOffOfficerId: event.target.value || null }))} className={field}>
            <option value="">{officerError ? "Không tải được danh sách" : !officers ? "Đang tải người duyệt…" : officers.length ? "Chọn người duyệt" : "Chưa có người đủ quyền duyệt"}</option>
            {form.timeOffOfficerId && !officers?.some(person => person.id === form.timeOffOfficerId) && <option value={form.timeOffOfficerId} disabled>{record?.timeOffOfficerName ?? "Người duyệt đã chọn"}{officers ? " (không còn đủ điều kiện)" : ""}</option>}
            {officers?.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select></label>
          <p id="leave-type-officer-help" className="text-xs text-zinc-500">Đơn mới của loại nghỉ này được giao cho người đã chọn, kể cả khi nhân viên có cấp trên. Đơn của chính người duyệt sẽ theo tuyến của họ.</p>
          {officerError && <div className="flex flex-wrap items-center gap-2"><p role="alert" className="text-sm text-red-600">{officerError}</p><button type="button" className={leaveTypeButton} onClick={() => setOfficerError("")}>Thử lại</button></div>}
        </div>}
      </fieldset>
      {form.approvalMode !== "NO_VALIDATION" && <div>
        <label htmlFor="leave-escalation-duration" className="mb-1.5 block text-sm font-medium">Báo cấp trên của người duyệt sau</label>
        <DurationField id="leave-escalation-duration" value={hoursToMinutes(form.escalationAfterHours ?? 2)} onChange={minutes => setForm(current => ({ ...current, escalationAfterHours: minutes / 60 }))} disabled={busy} describedBy="leave-escalation-help" />
        <p id="leave-escalation-help" className="mt-1.5 text-xs text-zinc-500">Chọn giờ và phút, tối thiểu 1 phút. Tính liên tục, kể cả ngoài giờ. Khi đủ thời gian chờ, hệ thống báo cấp trên ở lượt kiểm tra tiếp theo (mỗi phút); cả hai người đều có thể duyệt. Áp dụng cho đơn mới.</p>
      </div>}
    </fieldset>
    {(!record || dirty) && <div className="mt-5 flex justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
      <button type="button" disabled={busy} onClick={reset} className={`${leaveTypeButton} border border-zinc-200 dark:border-zinc-700`}>{record ? "Hủy thay đổi" : "Hủy"}</button>
      <button type="submit" disabled={busy || !officerReady} className={`${leaveTypeButton} bg-brand-500 text-white hover:bg-brand-600`}>{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{busy ? "Đang lưu…" : "Lưu"}</button>
    </div>}
  </form>;
}
