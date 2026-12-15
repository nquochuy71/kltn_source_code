"use client";

import { useEffect, useId, useRef } from "react";
import { DateField } from "@/components/ui/date-field";
import { parseCustomFieldOptions } from "@/lib/custom-fields/types";
import { formatCurrency, formatDate, SERVICE_STATUS_LABEL } from "@/lib/format";
import { useCustomerProfile } from "./CustomerProfileWorkspace";
import type { ProfileField } from "./customer-profile-draft";

type Option = { value: string; label: string };
type Field = {
  name: ProfileField | `custom.${string}`;
  label: string;
  type?: "text" | "number" | "date" | "select" | "boolean" | "textarea" | "multi";
  options?: Option[];
  required?: boolean;
  currency?: boolean;
};
const taxOptions = [{ value: "", label: "Chưa thiết lập" }, { value: "CHUA_RO", label: "Chưa rõ / Cần tư vấn thêm" },
  { value: "KHAU_TRU", label: "Khấu trừ thuế GTGT" }, { value: "TRUC_TIEP", label: "Trực tiếp trên GTGT" }];
const revenueOptions = [{ value: "", label: "Chưa thiết lập" }, { value: "ZERO_NEW", label: "Chưa phát sinh / Mới thành lập" },
  { value: "BELOW_3B", label: "Dưới 3 tỷ VNĐ/năm" }, { value: "FROM_3B_TO_10B", label: "Từ 3 tỷ - 10 tỷ VNĐ/năm" },
  { value: "FROM_10B_TO_50B", label: "Từ 10 tỷ - 50 tỷ VNĐ/năm" }, { value: "ABOVE_50B", label: "Trên 50 tỷ VNĐ/năm" },
  { value: "CHUA_RO", label: "Chưa xác định / Khách chưa cung cấp" }];
const legacyRevenueOptions = [
  { value: "BELOW_10B", label: "Dưới 10 tỷ VNĐ/năm (Chuẩn cũ)" }, { value: "UNDER_10B", label: "Dưới 10 tỷ VNĐ/năm (Chuẩn cũ)" },
  { value: "10B_TO_50B", label: "Từ 10 tỷ - 50 tỷ VNĐ/năm (Chuẩn cũ)" }, { value: "OVER_50B", label: "Trên 50 tỷ VNĐ/năm (Chuẩn cũ)" },
];
const surveyedOptions = [{ value: "", label: "Chưa thiết lập" }, { value: "CHUA_RO", label: "Chưa rõ / Cần khảo sát thêm" },
  { value: "true", label: "Có phát sinh" }, { value: "false", label: "Không phát sinh" }];
const yesNo = [{ value: "true", label: "Có" }, { value: "false", label: "Không" }];

export function CustomerProfileValue({ name, label, type = "text", options, required, currency, heading = false }: Field & { heading?: boolean }) {
  const profile = useCustomerProfile();
  const id = useId();
  const editor = useRef<HTMLDivElement>(null);
  const custom = name.startsWith("custom.");
  const field = custom ? name.slice(7) : name;
  const raw = profile ? custom ? profile.draft.customFields[field] : profile.draft[name as ProfileField] : "";
  const text = raw == null ? "" : String(raw);
  const choices = type === "boolean" ? yesNo : options;
  const display = raw == null || text === "" ? "—"
    : choices?.find((option) => option.value === text)?.label ?? (type === "date" ? formatDate(text)
    : currency ? formatCurrency(Number(text)) : Array.isArray(raw) ? raw.join(", ") : text);
  const editing = !!profile?.canEdit && profile.activeField === name;
  const error = profile?.errors[name];

  useEffect(() => {
    if (editing) editor.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea")?.focus();
  }, [editing]);

  if (!profile) return null;
  function change(value: string | boolean | string[]) {
    if (!profile) return;
    if (custom) profile.updateCustom(field, type === "number" ? value === "" ? "" : Number(value)
      : type === "boolean" || ["hasImportExport", "hasBranchesOrPos"].includes(field)
        ? value === "true" ? true : value === "false" ? false : value : value);
    else profile.update(name as ProfileField, type === "boolean" ? value === "true" || value === true : String(value));
  }
  const control = "w-full min-w-0 rounded-md border border-brand-300 bg-white px-2 py-1.5 text-sm font-medium text-zinc-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-50";
  return <div className="min-w-0">
    {editing ? <div ref={editor} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); profile.setActiveField(null); } }}>
      {type === "date" ? <DateField id={id} value={text} onChange={change} disabled={profile.pending} invalid={!!error} describedBy={error ? `${id}-error` : undefined} />
        : type === "multi" ? <div role="group" aria-label={label} className="space-y-1 rounded-md border border-brand-300 p-2">{choices?.map((option) =>
          <label key={option.value} className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={profile.pending}
            checked={Array.isArray(raw) && raw.includes(option.value)} onChange={(event) => change(event.target.checked
              ? [...(Array.isArray(raw) ? raw.map(String) : []), option.value] : (Array.isArray(raw) ? raw.map(String).filter((value) => value !== option.value) : []))} />{option.label}</label>)}</div>
        : choices ? <select id={id} aria-label={label} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
          value={text} disabled={profile.pending} className={control} onChange={(event) => change(event.target.value)} onBlur={() => profile.setActiveField(null)}>
          {!choices.some((option) => option.value === text) && <option value={text}>{text || "Chưa thiết lập"}</option>}
          {choices.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select> : type === "textarea" ? <textarea id={id} aria-label={label} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
          value={text} rows={3} disabled={profile.pending} className={control} onChange={(event) => change(event.target.value)} onBlur={() => profile.setActiveField(null)} />
        : <input id={id} type={type === "number" ? "number" : "text"} step={type === "number" ? 1 : undefined}
          aria-label={label} aria-required={required} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
          value={text} disabled={profile.pending} className={`${control} ${heading ? "text-2xl font-bold" : ""}`}
          onChange={(event) => change(event.target.value)} onBlur={() => profile.setActiveField(null)} />}
    </div> : profile.canEdit ? <button type="button" disabled={profile.pending} onClick={() => profile.setActiveField(name)}
      aria-label={`Sửa ${label.toLocaleLowerCase("vi-VN")}`} title={heading ? display : "Bấm để sửa"}
      className={`rounded text-left hover:bg-brand-50 focus-visible:outline-brand-500 ${heading ? "block w-max max-w-full truncate text-2xl font-bold" : "-mx-1 w-full whitespace-pre-wrap break-words px-1 text-sm font-medium"} ${display === "—" ? "text-zinc-400" : "text-zinc-900"}`}>
      {display}
    </button> : <span className={heading ? "block truncate" : "whitespace-pre-wrap break-words"} title={heading ? display : undefined}>{display}</span>}
    {error && <p id={`${id}-error`} className="mt-1 text-xs text-red-600">{error}</p>}
  </div>;
}

export function CustomerProfileSection({ section }: { section: "legal" | "tax" | "service" }) {
  const profile = useCustomerProfile();
  if (!profile) return null;
  const household = profile.draft.customerType === "HO_KINH_DOANH";
  const staff = [{ value: "", label: "Chưa phân công" }, ...profile.staff.map((user) => ({ value: user.id, label: user.name }))];
  const fields: Field[] = section === "legal" ? [
    { name: "customerType", label: "Loại hình", options: [{ value: "DOANH_NGHIEP", label: "Doanh nghiệp / Công ty" }, { value: "HO_KINH_DOANH", label: "Hộ kinh doanh" }] },
    { name: "taxCode", label: household ? "Mã số thuế / Số định danh chủ hộ" : "Mã số thuế", required: !household },
    { name: "fileCode", label: "Mã hồ sơ" }, { name: "identityCard", label: "Số CCCD đại diện / chủ sở hữu" },
    { name: "address", label: "Địa chỉ", required: true }, { name: "businessField", label: "Lĩnh vực kinh doanh", required: true },
    { name: "charterCapital", label: "Vốn điều lệ", type: "number", currency: true }, { name: "establishedAt", label: "Ngày thành lập / Đăng ký", type: "date" },
    { name: "legalRepName", label: household ? "Tên chủ hộ" : "Người ĐDPL", required: true },
    { name: "legalRepTitle", label: "Chức vụ", required: true }, { name: "legalRepBirthday", label: "Ngày sinh ĐDPL", type: "date" },
  ] : section === "tax" ? [
    { name: "taxAgent", label: "Cơ quan thuế" }, { name: "vatMethod", label: "Phương pháp tính thuế", options: taxOptions },
    { name: "taxPeriod", label: "Kỳ kê khai thuế", options: [{ value: "", label: "Chưa thiết lập" }, { value: "THANG", label: "Theo Tháng" }, { value: "QUY", label: "Theo Quý" }] },
    { name: "custom.annualRevenueRange", label: "Quy mô doanh thu năm", options: [...revenueOptions,
      ...legacyRevenueOptions.filter((option) => option.value === profile.draft.customFields.annualRevenueRange)] },
    { name: "custom.hasImportExport", label: "Hoạt động Xuất - Nhập Khẩu", options: surveyedOptions },
    { name: "custom.hasBranchesOrPos", label: "Chi nhánh / HĐ Máy tính tiền POS", options: surveyedOptions },
    { name: "firstTaxPeriod", label: "Kỳ tính thuế đầu tiên" }, { name: "serviceStartDate", label: "Ngày tiếp nhận", type: "date" },
    { name: "accountingSoft", label: "Phần mềm kế toán" }, { name: "invoiceSoft", label: "Phần mềm hoá đơn" },
    { name: "estimatedDocuments", label: "Số lượng HĐ dự kiến/tháng", type: "number" }, { name: "employeeCount", label: "Số lượng lao động", type: "number" },
    { name: "hasPayrollBhxh", label: "Có làm lương & BHXH không?", type: "boolean" },
    { name: "priorAccountingStatus", label: "Tình trạng sổ sách cũ", type: "textarea" }, { name: "priorTaxObligation", label: "Nợ thuế / Nghĩa vụ tồn", type: "textarea" },
  ] : [
    { name: "managerId", label: "Người quản lý", options: staff, required: true },
    { name: "assigneeId", label: "Người phụ trách", options: staff, required: true },
    { name: "executorId", label: "Người thực hiện", options: [{ value: "", label: "Mặc định theo chuyên viên" }, ...staff.slice(1)] },
    { name: "needsReview", label: "Cần rà soát hồ sơ", type: "boolean" },
    { name: "reviewNote", label: "Lưu ý rà soát", type: "textarea" }, { name: "scaleNote", label: "Ghi chú nội bộ", type: "textarea" },
  ];
  return <dl className="grid gap-x-8 sm:grid-cols-2">
    {section === "service" && <div className="grid min-w-0 gap-1 border-b border-zinc-100 py-3 lg:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] lg:gap-4">
      <dt className="text-sm text-zinc-600">Trạng thái dịch vụ</dt><dd className="text-sm font-medium">{SERVICE_STATUS_LABEL[profile.draft.serviceStatus as keyof typeof SERVICE_STATUS_LABEL] ?? profile.draft.serviceStatus}</dd>
    </div>}
    {fields.map((field) => <div key={field.name} className="grid min-w-0 gap-1 border-b border-zinc-100 py-3 lg:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] lg:gap-4">
      <dt className="text-sm text-zinc-600">{field.label}</dt><dd className="min-w-0"><CustomerProfileValue {...field} /></dd>
    </div>)}
  </dl>;
}

export function CustomerProfileCustomFields() {
  const profile = useCustomerProfile();
  if (!profile) return null;
  const definitions = profile.definitions.filter((definition) => definition.active && (!definition.applicableCustomerTypes
    || definition.applicableCustomerTypes.split(",").includes(profile.draft.customerType))).sort((a, b) => a.order - b.order);
  if (!definitions.length) return null;
  return <section className="space-y-3"><h3 className="text-base font-semibold">Thông tin thuộc tính tùy biến</h3>
    <dl className="grid gap-4 sm:grid-cols-2">{definitions.map((definition) => <div key={definition.id} className="min-w-0 border-b border-zinc-100 pb-3">
      <dt className="mb-1 text-sm text-zinc-600">{definition.fieldLabel}</dt><dd><CustomerProfileValue name={`custom.${definition.fieldKey}`} label={definition.fieldLabel}
        required={definition.isRequired} type={({ TEXT: "text", NUMBER: "number", DATE: "date", SELECT: "select", BOOLEAN: "boolean", MULTI_SELECT: "multi" } as const)[definition.fieldType]}
        options={definition.fieldType === "SELECT" ? [{ value: "", label: "Chưa thiết lập" }, ...parseCustomFieldOptions(definition.options)]
          : definition.fieldType === "MULTI_SELECT" ? parseCustomFieldOptions(definition.options) : undefined} /></dd>
    </div>)}</dl>
  </section>;
}
