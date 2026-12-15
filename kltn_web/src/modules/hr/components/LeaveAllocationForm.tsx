"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, Save } from "lucide-react";
import { DateField } from "@/components/ui/date-field";
import { homNayIso } from "@/lib/date-vn";
import { formatDateTime } from "@/lib/format";
import type { getAllocationContext, getLeaveAllocationDetail } from "../leave-allocation-service";

export type AllocationContext = Awaited<ReturnType<typeof getAllocationContext>>;
export type AllocationDetail = Awaited<ReturnType<typeof getLeaveAllocationDetail>>;
export type AllocationFormValue = { name: string; leaveTypeCode: string; days: number; startDate: string; endDate: string | null; note: string; userIds: string[] };
export const ALLOCATION_LABELS = { PENDING: "Chờ duyệt", APPROVED: "Đã duyệt", REFUSED: "Từ chối" };
export const allocationButton = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50";
const field = "h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-500 disabled:opacity-60 dark:border-zinc-700 dark:disabled:bg-zinc-900 dark:disabled:text-zinc-400";
const dateField = "[&_input:disabled]:bg-zinc-50 [&_input:disabled]:text-zinc-500 dark:[&_input:disabled]:bg-zinc-900 dark:[&_input:disabled]:text-zinc-400";

export function AllocationStatus({ status }: { status: AllocationDetail["status"] }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ${status === "APPROVED" ? "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300" : status === "REFUSED" ? "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300" : "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"}`}>{ALLOCATION_LABELS[status]}</span>;
}

export function AllocationForm({ context, record, busy, onSave, onCancel, onDirtyChange, actions }: {
  context: AllocationContext; record?: AllocationDetail; busy: boolean; onSave: (value: AllocationFormValue) => void; onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void; actions?: (dirty: boolean) => ReactNode;
}) {
  const types = context.types.filter(type => context.manage || type.employeeRequests);
  const editable = !record || record.canEdit || record.canEditDetails;
  const fullEdit = !record || record.canEdit;
  const entitlementEdit = editable;
  const [name, setName] = useState(record?.name ?? ""), [code, setCode] = useState(record?.leaveTypeCode ?? types[0]?.code ?? "");
  const [days, setDays] = useState(record ? String(record.days) : ""), [start, setStart] = useState(record?.startDate ?? homNayIso());
  const [end, setEnd] = useState(record?.endDate ?? ""), [note, setNote] = useState(record?.note ?? "");
  const [userIds, setUserIds] = useState<string[]>(record ? [record.userId] : context.manage ? [] : context.employees.map(item => item.id));
  const [error, setError] = useState("");
  const dirty = Boolean(record && (editable && (name !== record.name || days !== String(record.days) || start !== record.startDate || end !== (record.endDate ?? ""))
    || fullEdit && (note !== (record.note ?? "") || code !== record.leaveTypeCode)));
  const lastDirty = useRef(false);
  useEffect(() => {
    if (lastDirty.current === dirty) return;
    lastDirty.current = dirty; onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  const reset = () => {
    if (!record) { onCancel(); return; }
    setName(record.name); setCode(record.leaveTypeCode); setDays(String(record.days)); setStart(record.startDate);
    setEnd(record.endDate ?? ""); setNote(record.note ?? ""); setError("");
  };
  return <form onSubmit={event => {
    event.preventDefault(); if (busy || !editable || record && !dirty) return;
    if (!userIds.length) { setError("Chọn ít nhất một nhân viên nhận phép."); return; }
    setError(""); onSave({ name, leaveTypeCode: code, days: Number(days), startDate: start, endDate: end || null, note, userIds });
  }} className="space-y-5 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
    <fieldset disabled={busy} className="space-y-5">
      <label className="block text-sm font-medium">Mô tả{editable && " *"}<input autoFocus={!record} disabled={!editable} required minLength={2} maxLength={150} value={name} onChange={event => setName(event.target.value)} className={`${field} mt-1.5 ${record ? "font-semibold" : ""}`} /></label>
      {record && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"><AllocationInfo label="Nhân viên" value={record.userName} /><AllocationInfo label="Mã nhân viên" value={record.userCode ?? "—"} /><AllocationInfo label="Phòng ban" value={record.department ?? "—"} /></div>}
      <div className={`grid gap-5 sm:grid-cols-2 ${record ? "lg:grid-cols-3" : ""}`}>
        <label className="block text-sm font-medium">Loại ngày nghỉ{fullEdit && " *"}<select required disabled={!fullEdit} value={code} onChange={event => setCode(event.target.value)} className={`${field} mt-1.5`}>
          {!types.some(type => type.code === code) && <option value={code}>{record?.leaveTypeLabel ?? "Chọn loại ngày nghỉ"}</option>}
          {types.map(type => <option key={type.code} value={type.code}>{type.label}</option>)}
        </select></label>
        <label className="block text-sm font-medium">Số ngày cấp{entitlementEdit && " *"}<input disabled={!entitlementEdit} type="number" required min="0.00001" step="any" max="10000" value={days} onChange={event => setDays(event.target.value)} className={`${field} mt-1.5`} /></label>
        <div><label htmlFor="allocation-start" className="mb-1.5 block text-sm font-medium">Ngày bắt đầu{entitlementEdit && " *"}</label><DateField id="allocation-start" className={dateField} strictInput required disabled={busy || !entitlementEdit} value={start} onChange={setStart} /></div>
        <div><label htmlFor="allocation-end" className="mb-1.5 block text-sm font-medium">Ngày hết hạn</label><DateField id="allocation-end" className={dateField} strictInput disabled={busy || !entitlementEdit} value={end} min={start} onChange={setEnd} placeholder={record && !record.endDate ? "Không giới hạn" : undefined} />{entitlementEdit && <p className="mt-1 text-xs text-zinc-500">Để trống nếu không giới hạn.</p>}</div>
        {record && <><AllocationInfo label="Người tạo" value={record.createdByName} /><AllocationInfo label="Ngày tạo" value={formatDateTime(record.createdAt)} />{record.reviewedByName && <AllocationInfo label="Người xử lý" value={record.reviewedByName} />}{record.reviewedAt && <AllocationInfo label="Ngày xử lý" value={formatDateTime(record.reviewedAt)} />}</>}
      </div>
      {!record && (context.manage ? <fieldset><legend className="mb-2 text-sm font-medium">Nhân viên nhận phép *</legend><div className="grid max-h-56 gap-3 overflow-y-auto rounded-lg border border-zinc-200 p-3 sm:grid-cols-2 dark:border-zinc-700">{context.employees.map(employee => <label key={employee.id} className="flex items-start gap-2 text-sm"><input type="checkbox" checked={userIds.includes(employee.id)} onChange={event => setUserIds(current => event.target.checked ? [...current, employee.id] : current.filter(id => id !== employee.id))} className="mt-1 accent-brand-500" /><span>{employee.name}<span className="block text-xs text-zinc-500">{employee.department}</span></span></label>)}</div></fieldset>
          : <p className="text-sm">Nhân viên nhận phép: <strong>{context.employees[0]?.name}</strong></p>)}
      <label className="block text-sm font-medium">Ghi chú<textarea disabled={!fullEdit} rows={3} maxLength={2000} value={note} onChange={event => setNote(event.target.value)} className={`${field} mt-1.5 h-auto py-3 font-normal`} /></label>
    </fieldset>
    {record?.refusalReason && <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800"><p className="mb-2 text-xs font-medium text-red-600">Lý do từ chối / thu hồi</p><p className="whitespace-pre-wrap break-words text-sm">{record.refusalReason}</p></div>}
    {record?.legacy && <p className="text-xs text-zinc-500">Khoản cấp được chuyển từ dữ liệu cũ.</p>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {(!record || actions || dirty) && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
      <div className="flex flex-wrap gap-2">{actions?.(dirty)}</div>
      {editable && (!record || dirty) && <div className="flex gap-2"><button type="button" disabled={busy} onClick={reset} className={`${allocationButton} border border-zinc-200 dark:border-zinc-700`}>{record ? "Hủy thay đổi" : "Hủy"}</button><button type="submit" disabled={busy} className={`${allocationButton} bg-brand-500 text-white hover:bg-brand-600`}>{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{busy ? "Đang lưu…" : "Lưu"}</button></div>}
    </div>}
  </form>;
}

function AllocationInfo({ label, value }: { label: string; value: string }) {
  return <label className="block text-sm font-medium">{label}<input disabled value={value} className={`${field} mt-1.5`} /></label>;
}
