"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowLeft, BriefcaseBusiness, Mail, Save, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { DateField } from "@/components/ui/date-field";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { erpButtonClass } from "@/components/ui/erp-button";
import { ROLE_LABEL } from "@/lib/format";
import { isoToVn } from "@/lib/date-vn";
import { upsertEmployeeProfileAction, type EmployeeProfileDetail, type EmployeeProfileField, type UpsertEmployeeProfileInput } from "../actions";

const inputClass = "w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white dark:disabled:bg-zinc-900 dark:disabled:text-zinc-500";
const contractTypes = ["Chính thức", "Thử việc", "Cộng tác viên", "Học việc / Thực tập"];
const employmentTypes = ["Toàn thời gian", "Bán thời gian"];

function initialForm(employee: EmployeeProfileDetail["employee"]): UpsertEmployeeProfileInput {
  return {
    userId: employee.id, code: employee.profile?.code || `NV-${employee.id.slice(-6).toUpperCase()}`,
    position: employee.profile?.position || "", departmentId: employee.departmentId || "", positionId: employee.positionId || "",
    leaveApproverId: employee.leaveApproverId || "",
    contractType: employee.profile?.contractType || "Chính thức", employmentType: employee.profile?.employmentType || "Toàn thời gian",
    hireDate: employee.profile?.hireDate || "", birthday: employee.profile?.birthday || "", idNumber: employee.profile?.idNumber || "",
    phone: employee.profile?.phone || "", address: employee.profile?.address || "",
  };
}

export function EmployeeProfileRecord({ data }: { data: EmployeeProfileDetail }) {
  const { employee, options, canEdit, fields, navigation } = data;
  const router = useRouter();
  const formId = useId();
  const [baseline, setBaseline] = useState(() => initialForm(employee));
  const [form, setForm] = useState(() => initialForm(employee));
  const [saving, setSaving] = useState(false), [error, setError] = useState("");
  const [refreshing, startRefresh] = useTransition();
  const mutation = useRef(false);
  const busy = saving || refreshing, dirty = JSON.stringify(form) !== JSON.stringify(baseline);
  const positions = options.positions.filter(position => !form.departmentId || position.departmentId === form.departmentId);
  const update = (field: EmployeeProfileField, value: string) => {
    if (!fields[field]?.editable) return;
    setForm(previous => ({ ...previous, [field]: value,
      ...(field === "departmentId" ? { positionId: "", position: "" } : field === "positionId" ? { position: "" } : {}),
    }));
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canEdit || !dirty || busy || mutation.current) return;
    mutation.current = true; setSaving(true); setError("");
    const submitted = { ...form };
    try {
      const result = await upsertEmployeeProfileAction(submitted);
      if (!result.success) { setError(result.error || "Không thể lưu hồ sơ nhân viên."); return; }
      setBaseline(submitted); toast.success("Đã lưu hồ sơ nhân viên."); startRefresh(() => router.refresh());
    } catch { setError("Không thể kết nối máy chủ. Vui lòng thử lại."); }
    finally { mutation.current = false; setSaving(false); }
  };

  return <div className="space-y-5">
    {navigation.hrList
      ? <Link href="/hr/nhan-vien" className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-brand-600 focus-visible:outline-brand-500"><ArrowLeft className="h-4 w-4" />Hồ sơ nhân sự</Link>
      : <button type="button" onClick={() => window.history.length > 1 ? router.back() : router.replace("/messages")} className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-brand-600 focus-visible:outline-brand-500"><ArrowLeft className="h-4 w-4" />Quay lại</button>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-2xl font-bold text-zinc-900 dark:text-white"><UserRound className="h-7 w-7 text-brand-500" />Hồ sơ nhân viên</h1>
      {canEdit && dirty && <div className="ml-auto flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => { setForm({ ...baseline }); setError(""); }} className={erpButtonClass("secondary")}>Hủy thay đổi</button>
        <button type="submit" form={formId} disabled={busy} className={erpButtonClass("primary")}><Save className="h-4 w-4" />{busy ? "Đang lưu…" : "Lưu"}</button>
      </div>}
    </div>
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    <section className="rounded-lg border border-zinc-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
        <UserAvatar name={employee.name} avatarUrl={employee.avatarUrl} className="h-16 w-16 bg-brand-50 text-xl" imageSizes="64px" />
        <div className="min-w-0 flex-1"><h2 className="break-words text-xl font-bold text-zinc-900 dark:text-white">{employee.name}</h2>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-zinc-500"><span className="inline-flex items-center gap-1.5 break-all"><Mail className="h-4 w-4 shrink-0" />{employee.email}</span><span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 shrink-0" />{ROLE_LABEL[employee.role] ?? employee.role}</span></div>
          <p className="mt-1 text-sm text-zinc-500">{employee.department} · {employee.position}</p>
        </div>
        </div>
        <span className={`self-start rounded-md px-3 py-1 text-xs font-semibold sm:self-auto ${employee.active ? "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"}`}>{employee.active ? employee.profile?.contractType || "Chưa thiết lập" : "Tài khoản ngừng hoạt động"}</span>
      </div>
    </section>

    {!canEdit && <p className="text-sm text-zinc-500">Bạn đang xem hồ sơ với quyền chỉ đọc.</p>}
    <form id={formId} onSubmit={save} className="space-y-4">
      <fieldset disabled={!canEdit || busy} className="grid min-w-0 gap-5 lg:grid-cols-2">
        <ProfileSection title="Thông tin cá nhân" icon={UserRound}>
          <div className="grid gap-4 sm:grid-cols-2">
            <ProfileField label="Mã nhân viên" id="employee-code" access={fields.code} busy={busy} value={form.code || ""} onChange={value => update("code", value)} />
            <ProfileField label="Số CCCD / CMND" id="employee-id-number" access={fields.idNumber} busy={busy} value={form.idNumber || ""} onChange={value => update("idNumber", value)} />
            <ProfileField label="Số điện thoại" id="employee-phone" kind="tel" access={fields.phone} busy={busy} value={form.phone || ""} onChange={value => update("phone", value)} />
            <ProfileField label="Ngày sinh" id="employee-birthday" kind="date" access={fields.birthday} busy={busy} value={form.birthday || ""} onChange={value => update("birthday", value)} />
          </div>
          <ProfileField label="Địa chỉ thường trú / tạm trú" id="employee-address" kind="textarea" access={fields.address} busy={busy} value={form.address || ""} onChange={value => update("address", value)} />
        </ProfileSection>

        <ProfileSection title="Thông tin công việc" icon={BriefcaseBusiness}>
          <div className="grid gap-4 sm:grid-cols-2">
            <ProfileField label="Phòng ban" id="employee-department" kind="select" access={fields.departmentId} busy={busy} value={form.departmentId || ""} displayValue={employee.department} placeholder="Chưa gán phòng ban" options={options.departments.map(item => ({ value: item.id, label: item.name }))} onChange={value => update("departmentId", value)} />
            <ProfileField label="Vị trí" id="employee-position" kind="select" access={fields.positionId} busy={busy} value={form.positionId || ""} displayValue={employee.position} placeholder={form.position && !form.positionId ? form.position : "Chưa gán vị trí"} options={positions.map(item => ({ value: item.id, label: item.name }))} onChange={value => update("positionId", value)} />
            <ProfileField label="Quản lý trực tiếp" id="employee-supervisor" access={fields.supervisorName} busy={busy} value={employee.supervisorName} />
            <ProfileField label="Trạng thái làm việc" id="employee-contract" kind="select" access={fields.contractType} busy={busy} value={form.contractType || ""} options={[...new Set([...contractTypes, form.contractType].filter(Boolean))].map(value => ({ value: value!, label: value! }))} onChange={value => update("contractType", value)} />
            <ProfileField label="Hình thức làm việc" id="employee-employment" kind="select" access={fields.employmentType} busy={busy} value={form.employmentType || ""} options={[...new Set([...employmentTypes, form.employmentType].filter(Boolean))].map(value => ({ value: value!, label: value! }))} onChange={value => update("employmentType", value)} />
            <ProfileField label="Ngày vào làm" id="employee-hire-date" kind="date" access={fields.hireDate} busy={busy} value={form.hireDate || ""} onChange={value => update("hireDate", value)} />
          </div>
          <ProfileField label="Người duyệt nghỉ phép" id="employee-leave-approver" kind="select" access={fields.leaveApproverId} busy={busy} value={form.leaveApproverId || ""} displayValue={employee.leaveApproverName} placeholder="Tự chọn theo tuyến quản lý" onChange={value => update("leaveApproverId", value)} options={[
            ...(employee.leaveApproverId && !options.leaveApprovers.some(person => person.id === employee.leaveApproverId) ? [{ value: employee.leaveApproverId, label: `${employee.leaveApproverName} (không còn đủ điều kiện)`, disabled: true }] : []),
            ...options.leaveApprovers.filter(person => person.id !== employee.id).map(person => ({ value: person.id, label: person.name })),
          ]} description="Để trống để chọn theo tuyến quản lý. Thay đổi áp dụng cho đơn nghỉ phép mới." />
          {navigation.allocations && <Link href="/nghi-phep/cap-phep" className="inline-flex text-sm font-medium text-brand-600 hover:underline focus-visible:outline-brand-500">Quản lý cấp phép nghỉ</Link>}
        </ProfileSection>
      </fieldset>
    </form>
  </div>;
}

function ProfileSection({ title, icon: Icon, children }: { title: string; icon: typeof UserRound; children: ReactNode }) {
  return <section className="min-w-0 rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"><h2 className="flex items-center gap-2 border-b border-zinc-200 px-5 py-4 font-semibold dark:border-zinc-800"><Icon className="h-4 w-4 text-brand-500" />{title}</h2><div className="space-y-4 p-5">{children}</div></section>;
}

function ProfileField({ label, id, access, busy, value, displayValue, kind = "text", options = [], placeholder, description, onChange }: {
  label: string; id: string; access?: { editable: boolean }; busy: boolean; value: string; displayValue?: string;
  kind?: "text" | "tel" | "date" | "select" | "textarea";
  options?: { value: string; label: string; disabled?: boolean }[];
  placeholder?: string; description?: string; onChange?: (value: string) => void;
}) {
  if (!access) return null;
  const disabled = busy || !access.editable;
  const readonlyValue = displayValue ?? (kind === "date" ? isoToVn(value) : value);
  return <div className="min-w-0">
    <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-zinc-500">{label}</label>
    {!access.editable
      ? <input id={id} value={readonlyValue || "Chưa thiết lập"} disabled className={inputClass} />
      : kind === "date"
        ? <DateField id={id} value={value} disabled={disabled} onChange={next => onChange?.(next)} />
        : kind === "select"
          ? <select id={id} value={value} disabled={disabled} onChange={event => onChange?.(event.target.value)} className={inputClass}>
            {placeholder && <option value="">{placeholder}</option>}
            {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
          </select>
          : kind === "textarea"
            ? <textarea id={id} rows={3} value={value} disabled={disabled} onChange={event => onChange?.(event.target.value)} className={inputClass} />
            : <input id={id} type={kind} value={value} disabled={disabled} onChange={event => onChange?.(event.target.value)} className={inputClass} />}
    {description && access.editable && <p className="mt-1.5 text-xs text-zinc-500">{description}</p>}
  </div>;
}
