"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import type { User } from "@prisma/client";
import { CustomerType } from "@prisma/client";
import { SubmitButton } from "@/components/common/SubmitButton";
import { ACTION_IDLE } from "@/lib/action";
import { normalizeTaxCode, VIETNAM_TAX_CODE_REGEX } from "@/lib/tax-validator";
import { checkCustomerTaxCodeDuplicateAction, lookupCustomerTaxPayerAction, saveCustomer } from "./customerActions";
import { SERVICE_STATUS_LABEL } from "@/lib/format";
import { DateField } from "@/components/ui/date-field";
import { CustomFieldsFormSection } from "@/components/custom-fields/CustomFieldsFormSection";
import type { CustomFieldDefinitionDto } from "@/lib/custom-fields/types";
import { Building2, Store, Contact, Save, Search, Loader2 } from "lucide-react";
import type { CustomerFormData } from "./customer-profile-data";
export type { CustomerFormData } from "./customer-profile-data";

function iso(d: Date | string | null | undefined) {
  return d ? new Date(d).toISOString().slice(0, 10) : "";
}

const inputCls = "w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none dark:text-zinc-50";

const RequiredMark = () => <span className="ml-1 font-bold text-red-600" aria-hidden="true">*</span>;

const CUSTOMER_FORM_TABS = [
  { id: "tax", label: "Hồ sơ Thuế & Nghiệp vụ Kế toán" },
  { id: "service", label: "Dịch vụ & Phân công" },
] as const;

type CustomerFormTab = typeof CUSTOMER_FORM_TABS[number]["id"];

const F = ({ label, name, defaultValue, value, onChange, type = "text", required, autoFocus, placeholder }: {
  label: string; name: string; defaultValue?: string | number | null; value?: string; onChange?: (value: string) => void;
  type?: string; required?: boolean; autoFocus?: boolean; placeholder?: string;
}) => (
  <label className="block">
    <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">{label.replace(/ \*$/, "")}{required && <RequiredMark />}</span>
    {type === "date" ? (
      <DateField name={name} required={required} value={value} onChange={onChange} defaultValue={value === undefined ? defaultValue == null ? "" : String(defaultValue) : undefined} />
    ) : (
      <input name={name} type={type} required={required} autoFocus={autoFocus} placeholder={placeholder} value={value}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined} defaultValue={value === undefined ? defaultValue ?? "" : undefined} className={inputCls} />
    )}
  </label>
);

export function CustomerForm({
  customer,
  staff,
  customFieldDefinitions = [],
  heading,
}: {
  customer: CustomerFormData | null;
  staff: Pick<User, "id" | "name">[];
  customFieldDefinitions?: CustomFieldDefinitionDto[];
  heading?: ReactNode;
}) {
  const c = customer;
  const tabPrefix = useId();
  const [activeTab, setActiveTab] = useState<CustomerFormTab>("tax");
  const [customerType, setCustomerType] = useState<CustomerType>(
    (c?.customerType as CustomerType) ?? CustomerType.DOANH_NGHIEP
  );
  const initialIdentifier = c?.taxCode || (c?.customerType === "HO_KINH_DOANH" ? c.identityCard : "") || "";
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [lookupFields, setLookupFields] = useState(() => ({
    name: c?.name ?? "", address: c?.address ?? "", legalRepName: c?.legalRepName ?? "", taxAgent: c?.taxAgent ?? "",
  }));
  const [lookingUpTax, setLookingUpTax] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState<{ message: string; kind: "success" | "warning" | "error" } | null>(null);
  const lookupVersion = useRef(0);
  const [duplicateCheck, setDuplicateCheck] = useState<{ code: string; result: Awaited<ReturnType<typeof checkCustomerTaxCodeDuplicateAction>> }>();
  const [legalTitle, setLegalTitle] = useState(c?.legalRepTitle || (customerType === "HO_KINH_DOANH" ? "Chủ hộ" : "Giám đốc"));
  const [payroll, setPayroll] = useState(Boolean(c?.hasPayrollBhxh));
  const employeeInput = useRef<HTMLInputElement>(null);
  const taxIdentifier = identifier.trim();
  const validTaxIdentifier = VIETNAM_TAX_CODE_REGEX.test(taxIdentifier)
    && (customerType !== "DOANH_NGHIEP" || taxIdentifier.length !== 12);
  const duplicate = duplicateCheck?.code === taxIdentifier ? duplicateCheck.result : null;
  const customerId = c?.id ?? null;
  const shouldCheckDuplicate = validTaxIdentifier && (!c || normalizeTaxCode(initialIdentifier) !== normalizeTaxCode(taxIdentifier));

  useEffect(() => {
    if (!shouldCheckDuplicate) return;
    let active = true;
    const timer = setTimeout(() => {
      void checkCustomerTaxCodeDuplicateAction(taxIdentifier, customerId).then((result) => {
        if (active) setDuplicateCheck({ code: taxIdentifier, result });
      }).catch(() => {});
    }, 400);
    return () => { active = false; clearTimeout(timer); };
  }, [taxIdentifier, shouldCheckDuplicate, customerId]);

  useEffect(() => () => { lookupVersion.current += 1; }, []);

  function invalidateLookup() {
    lookupVersion.current += 1;
    setLookingUpTax(false);
    setLookupFeedback(null);
  }

  async function lookupTax() {
    if (lookingUpTax) return;
    if (!validTaxIdentifier) {
      toast.error("Vui lòng nhập mã số thuế hoặc số định danh đúng định dạng trước khi tra cứu.");
      return;
    }
    const version = ++lookupVersion.current;
    const code = normalizeTaxCode(taxIdentifier);
    const snapshot = { ...lookupFields };
    setLookingUpTax(true);
    setLookupFeedback(null);
    try {
      const result = await lookupCustomerTaxPayerAction(code);
      if (version !== lookupVersion.current) return;
      if (!result.ok || !result.data) {
        const message = !result.ok ? result.error : "Không nhận được thông tin doanh nghiệp.";
        setLookupFeedback({ message, kind: "error" });
        toast.error(message);
        return;
      }
      const { details, warning } = result.data;
      if (normalizeTaxCode(details.taxID) !== code) {
        setLookupFeedback({ message: "Kết quả tra cứu không khớp mã số thuế đang nhập.", kind: "error" });
        return;
      }
      const patch = { name: details.name, address: details.address, legalRepName: details.legalRep ?? "", taxAgent: details.taxDepartment };
      setLookupFields((previous) => {
        const next = { ...previous };
        for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
          // Keep fields the user edited while this lookup was in progress.
          if (patch[key] && previous[key] === snapshot[key]) next[key] = patch[key];
        }
        return next;
      });
      setIdentifier(code);
      const message = warning || (Object.values(patch).some(Boolean)
        ? "Đã lấy thông tin theo mã số thuế." : "Chưa có thông tin để tự điền. Bạn có thể nhập tay.");
      setLookupFeedback({ message, kind: warning ? "warning" : "success" });
      if (warning) toast.warning(warning);
      else toast.success(message);
    } catch {
      if (version !== lookupVersion.current) return;
      const message = "Không thể tra cứu lúc này. Bạn có thể nhập thông tin thủ công hoặc thử lại.";
      setLookupFeedback({ message, kind: "error" });
      toast.error(message);
    } finally {
      if (version === lookupVersion.current) setLookingUpTax(false);
    }
  }

  function changeCustomerType(next: CustomerType) {
    if (next !== customerType) invalidateLookup();
    const previousDefault = customerType === "HO_KINH_DOANH" ? "Chủ hộ" : "Giám đốc";
    if (!legalTitle || legalTitle === previousDefault) setLegalTitle(next === "HO_KINH_DOANH" ? "Chủ hộ" : "Giám đốc");
    setCustomerType(next);
  }
  const [taxPeriod, setTaxPeriod] = useState<string>((c?.taxPeriod as string) ?? "");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>(() => {
    return (c?.customFields ?? {}) as Record<string, unknown>;
  });
  const legacyRevenue: Record<string, string> = { BELOW_10B: "CHUA_RO", UNDER_10B: "CHUA_RO", "10B_TO_50B": "FROM_10B_TO_50B", OVER_50B: "ABOVE_50B" };
  const storedRevenue = String(customFieldValues.annualRevenueRange ?? "");
  const revenueRange = legacyRevenue[storedRevenue] ?? storedRevenue;
  const [state, formAction] = useActionState(
    (prev: typeof ACTION_IDLE, fd: FormData) => saveCustomer(c?.id ?? null, prev, fd),
    ACTION_IDLE
  );

  const navigated = useRef(false);
  useEffect(() => {
    if (state.ok && typeof state.data === "string" && !navigated.current) {
      navigated.current = true;
      toast.success(c ? "Đã lưu thay đổi" : "Đã tạo khách hàng");
      window.location.assign(`/customers/${state.data}`);
    }
  }, [state, c]);

  return (
    <form action={formAction} className="space-y-6" onInvalidCapture={(event) => {
      const firstInvalid = event.currentTarget.querySelector("input:invalid, select:invalid, textarea:invalid");
      if (event.target !== firstInvalid) return;
      const panel = (event.target as HTMLElement).closest<HTMLElement>("[data-customer-tab]");
      const tab = panel?.dataset.customerTab;
      if ((tab === "tax" || tab === "service") && tab !== activeTab) {
        flushSync(() => setActiveTab(tab));
      }
    }}>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {heading}
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <fieldset disabled={lookingUpTax}>
          <SubmitButton pendingText="Đang lưu…" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40">
            <Save className="h-4 w-4" aria-hidden="true" />
            Lưu
          </SubmitButton>
          </fieldset>
          <Link href={c ? `/customers/${c.id}` : "/customers"}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40">
            Hủy
          </Link>
        </div>
      </header>
      {!state.ok && (
        <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-900/50 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {state.error}
          {state.fieldErrors && <ul className="list-disc pl-5">{Object.values(state.fieldErrors).map((message) => <li key={message}>{message}</li>)}</ul>}
        </div>
      )}

      <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between" role="group" aria-label="Loại hình khách hàng">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Loại hình khách hàng<RequiredMark /></span>
        <input type="hidden" name="customerType" value={customerType} />
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <button type="button" onClick={() => changeCustomerType(CustomerType.DOANH_NGHIEP)} aria-pressed={customerType === CustomerType.DOANH_NGHIEP}
            className={`inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${customerType === CustomerType.DOANH_NGHIEP ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"}`}>
            <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            Doanh nghiệp
          </button>
          <button type="button" onClick={() => changeCustomerType(CustomerType.HO_KINH_DOANH)} aria-pressed={customerType === CustomerType.HO_KINH_DOANH}
            className={`inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${customerType === CustomerType.HO_KINH_DOANH ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"}`}>
            <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
            Hộ kinh doanh
          </button>
        </div>
      </div>

      <section aria-labelledby={tabPrefix + "-legal-title"}>
        <div className="flex items-center gap-2 border-b border-zinc-100 px-4 py-4 sm:px-6">
          <span className="rounded-lg bg-brand-50 p-2 text-brand-600">
            {customerType === CustomerType.DOANH_NGHIEP ? <Building2 className="h-4 w-4" aria-hidden="true" /> : <Store className="h-4 w-4" aria-hidden="true" />}
          </span>
          <h2 id={tabPrefix + "-legal-title"} className="text-base font-semibold text-zinc-900">
            {customerType === CustomerType.DOANH_NGHIEP ? "Thông tin pháp lý doanh nghiệp" : "Thông tin pháp lý Hộ kinh doanh"}
          </h2>
        </div>
        <div className="space-y-6 p-4 sm:p-6">
          <div>
            <h3 className="mb-4 text-xs font-semibold uppercase tracking-wider text-zinc-600">Thông tin {customerType === CustomerType.DOANH_NGHIEP ? "doanh nghiệp" : "hộ kinh doanh"} &amp; ngành nghề</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500" htmlFor={tabPrefix + "-tax-code"}>
                  {customerType === "DOANH_NGHIEP" ? "Mã số thuế doanh nghiệp" : "Mã số thuế / Số định danh chủ hộ"}
                  {customerType === "DOANH_NGHIEP" && <RequiredMark />}
                </label>
                <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                  <input id={tabPrefix + "-tax-code"} name="taxCode" className={inputCls + " min-w-0 flex-1"} value={identifier} inputMode="numeric" autoFocus={!c}
                    required={customerType === "DOANH_NGHIEP"} onChange={(event) => { invalidateLookup(); setIdentifier(event.target.value); }}
                    onBlur={() => { if (validTaxIdentifier) setIdentifier(normalizeTaxCode(identifier)); }}
                    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void lookupTax(); } }}
                    aria-invalid={Boolean(taxIdentifier && !validTaxIdentifier)} aria-describedby={tabPrefix + "-tax-feedback"}
                    placeholder={customerType === "DOANH_NGHIEP" ? "Ví dụ: 0318999111-001" : "Nhập MST hoặc số định danh 12 số"} />
                  <button type="button" onClick={() => void lookupTax()} disabled={!validTaxIdentifier || lookingUpTax} aria-busy={lookingUpTax}
                    title="Tra cứu thông tin doanh nghiệp theo mã số thuế"
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-100 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50">
                    {lookingUpTax ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
                    {lookingUpTax ? "Đang tra cứu…" : "Tra cứu"}
                  </button>
                </div>
                <div id={tabPrefix + "-tax-feedback"} aria-live="polite">
                  {taxIdentifier && !validTaxIdentifier && <p className="mt-1 text-xs text-red-600">Kiểm tra lại định dạng mã số thuế hoặc số định danh.</p>}
                  {lookupFeedback && <p className={"mt-1 text-xs " + (lookupFeedback.kind === "error" ? "text-red-600" : lookupFeedback.kind === "warning" ? "text-amber-700" : "text-brand-700")}>
                    {lookupFeedback.message}
                  </p>}
                </div>
                {shouldCheckDuplicate && duplicate?.duplicate && (
                  <p role="status" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
                    Mã này đã có trong hệ thống. {duplicate.customer && (
                      <Link target="_blank" rel="noopener noreferrer" className="font-semibold underline" href={"/customers/" + duplicate.customer.id}>
                        {duplicate.customer.name}{duplicate.customer.fileCode ? " · " + duplicate.customer.fileCode : ""}
                      </Link>
                    )}
                  </p>
                )}
              </div>
              <F label="Mã hồ sơ nội bộ" name="fileCode" defaultValue={c?.fileCode} placeholder={c ? "" : "Tự sinh nếu để trống (KH####)"} />
              <F label={customerType === CustomerType.DOANH_NGHIEP ? "Tên doanh nghiệp" : "Tên Hộ kinh doanh"} name="name"
                value={lookupFields.name} onChange={(name) => setLookupFields((previous) => ({ ...previous, name }))} required
                placeholder={customerType === CustomerType.DOANH_NGHIEP ? "Công ty TNHH..." : "Hộ kinh doanh..."} />
              <F label="Lĩnh vực / Ngành nghề" name="businessField" defaultValue={c?.businessField} required placeholder="VD: CNTT, Bán lẻ, Tư vấn..." />
              <F label="Ngày thành lập / Đăng ký" name="establishedAt" type="date" defaultValue={iso(c?.establishedAt)} />
              <div className="sm:col-span-2 lg:col-span-3">
                <F label="Địa chỉ trụ sở / Kinh doanh" name="address" value={lookupFields.address}
                  onChange={(address) => setLookupFields((previous) => ({ ...previous, address }))} required placeholder="Số nhà, tên đường, Phường/Xã, Quận/Huyện, Tỉnh/Thành phố" />
              </div>
            </div>
          </div>
          <div className="border-t border-zinc-100 pt-6">
            <h3 className="mb-4 text-xs font-semibold uppercase tracking-wider text-zinc-600">Tài chính &amp; thông tin người đại diện pháp luật</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Vốn điều lệ (VNĐ)</span>
                <span className="relative block">
                  <input name="charterCapital" type="number" defaultValue={c?.charterCapital != null ? Number(c.charterCapital) : ""} placeholder="0" className={inputCls + " pr-14"} />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-zinc-400" aria-hidden="true">VNĐ</span>
                </span>
              </label>
              <F label={customerType === CustomerType.DOANH_NGHIEP ? "Người đại diện pháp luật" : "Tên chủ hộ kinh doanh"}
                name="legalRepName" value={lookupFields.legalRepName} onChange={(legalRepName) => setLookupFields((previous) => ({ ...previous, legalRepName }))}
                required placeholder="Họ và tên đầy đủ" />
              {customerType === "DOANH_NGHIEP" ? <F label="Số CCCD chủ sở hữu/đại diện" name="identityCard" defaultValue={c?.identityCard} placeholder="12 chữ số CCCD" />
                : <input type="hidden" name="identityCard" value={c?.customerType === "HO_KINH_DOANH" ? c.identityCard ?? "" : ""} />}
              <F label="Chức vụ" name="legalRepTitle" value={legalTitle} onChange={setLegalTitle} required />
              <F label="Ngày sinh ĐDPL" name="legalRepBirthday" type="date" defaultValue={iso(c?.legalRepBirthday)} />
            </div>
          </div>
        </div>
      </section>

      {/* Primary Contact Section (Only when creating new customer) */}
      {!c && (
        <div className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <Contact className="h-5 w-5 text-brand-500" />
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
              Thông tin người liên hệ chính
            </h2>
          </div>
          <p className="text-xs text-zinc-400 mb-4">
            Nhập thông tin người liên hệ trực tiếp đại diện cho doanh nghiệp/hộ kinh doanh (ví dụ: Kế toán trưởng, Quản lý).
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <F
              label="Họ tên người liên hệ"
              name="contactName"
              placeholder="VD: Nguyễn Thị Hoa"
            />
            <F
              label="Số điện thoại / Zalo"
              name="contactPhone"
              placeholder="0912345xxx"
            />
            <F
              label="Email liên hệ"
              name="contactEmail"
              type="email"
              placeholder="mail@domain.com"
            />
          </div>
        </div>
      )}

      <div className="p-4 sm:p-6">
        <div role="tablist" aria-label="Thông tin nghiệp vụ khách hàng" className="mb-5 flex overflow-x-auto border-b border-zinc-200">
          {CUSTOMER_FORM_TABS.map((tab, index) => (
            <button key={tab.id} type="button" role="tab" id={`${tabPrefix}-tab-${tab.id}`}
              aria-controls={`${tabPrefix}-panel-${tab.id}`} aria-selected={activeTab === tab.id} tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? 0 : event.key === "End" ? CUSTOMER_FORM_TABS.length - 1
                  : (index + (event.key === "ArrowRight" ? 1 : -1) + CUSTOMER_FORM_TABS.length) % CUSTOMER_FORM_TABS.length;
                setActiveTab(CUSTOMER_FORM_TABS[next].id);
                document.getElementById(`${tabPrefix}-tab-${CUSTOMER_FORM_TABS[next].id}`)?.focus();
              }}
              className={`shrink-0 border-x border-t px-4 py-3 text-sm focus-visible:outline-brand-500 ${activeTab === tab.id ? "border-zinc-200 border-t-brand-600 bg-white text-brand-700" : "border-transparent text-zinc-500 hover:bg-zinc-50"}`}>
              {tab.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`${tabPrefix}-panel-tax`} aria-labelledby={`${tabPrefix}-tab-tax`} data-customer-tab="tax" hidden={activeTab !== "tax"}>
          <div className="grid gap-4 sm:grid-cols-2">
            <F
              label="Cơ quan thuế"
              name="taxAgent"
              value={lookupFields.taxAgent}
              onChange={(taxAgent) => setLookupFields((previous) => ({ ...previous, taxAgent }))}
              placeholder="VD: Chi cục Thuế Quận 1..."
            />
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Phương pháp tính thuế</span>
              <select name="vatMethod" defaultValue={c?.vatMethod ?? "CHUA_RO"} className={inputCls}>
                <option value="CHUA_RO">Chưa rõ / Cần tư vấn thêm</option>
                <option value="KHAU_TRU">Khấu trừ thuế GTGT</option>
                <option value="TRUC_TIEP">Trực tiếp trên GTGT (Doanh thu x Tỷ lệ %)</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Kỳ kê khai thuế</span>
              <select name="taxPeriod" value={taxPeriod} onChange={(e) => setTaxPeriod(e.target.value)} className={inputCls}>
                <option value="">— Chọn kỳ kê khai —</option>
                <option value="THANG">Theo Tháng</option>
                <option value="QUY">Theo Quý</option>
              </select>
            </label>
            <F
              label="Kỳ tính thuế đầu tiên"
              name="firstTaxPeriod"
              defaultValue={c?.firstTaxPeriod}
              placeholder="VD: Tháng 08/2026 hoặc Quý 3/2026..."
            />
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Quy mô doanh thu năm
              </span>
              <select
                value={revenueRange}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomFieldValues((prev) => ({ ...prev, annualRevenueRange: val }));

                }}
                className={inputCls}
              >
                <option value="">— Chọn quy mô doanh thu —</option>
                <option value="ZERO_NEW">Chưa phát sinh / Mới thành lập (0 VNĐ)</option>
                <option value="BELOW_3B">Dưới 3 tỷ VNĐ/năm (DN siêu nhỏ)</option>
                <option value="FROM_3B_TO_10B">Từ 3 tỷ - 10 tỷ VNĐ/năm (DN nhỏ - Phổ biến)</option>
                <option value="FROM_10B_TO_50B">Từ 10 tỷ - 50 tỷ VNĐ/năm</option>
                <option value="ABOVE_50B">Trên 50 tỷ VNĐ/năm</option>
                <option value="CHUA_RO">Chưa xác định / Khách chưa cung cấp</option>
              </select>
              {customerType === "DOANH_NGHIEP" && ["ZERO_NEW", "BELOW_3B", "FROM_3B_TO_10B", "FROM_10B_TO_50B", "ABOVE_50B"].includes(revenueRange) && (
                <span className="mt-1 block text-xs text-zinc-600">
                  Gợi ý khai GTGT theo {revenueRange === "ABOVE_50B" ? "tháng" : "quý"}. Đối chiếu doanh thu thực tế và xác nhận tại ô Kỳ kê khai thuế.
                </span>
              )}
            </label>
            <F
              label="Ngày tiếp nhận"
              name="serviceStartDate"
              type="date"
              defaultValue={iso(c?.serviceStartDate ?? c?.serviceStartAt)}
            />
            <F
              label="Phần mềm kế toán"
              name="accountingSoft"
              defaultValue={c?.accountingSoft}
              placeholder="VD: MISA, Fast, AMIS..."
            />
            <F
              label="Phần mềm hoá đơn"
              name="invoiceSoft"
              defaultValue={c?.invoiceSoft}
              placeholder="VD: VNPT, Viettel, MISA meInvoice..."
            />
            <F
              label="Số lượng HĐ dự kiến/tháng"
              name="estimatedDocuments"
              type="number"
              defaultValue={c?.estimatedDocuments ?? ""}
              placeholder="VD: 50"
            />
            <label className="flex items-center gap-2 pt-2 sm:col-span-2">
              <input
                type="checkbox"
                name="hasPayrollBhxh"
                checked={payroll}
                onChange={(e) => { setPayroll(e.target.checked); if (e.target.checked) employeeInput.current?.focus(); }}
                className="rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
              />
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                Có làm lương & BHXH không?
              </span>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-zinc-500">Số lượng lao động{payroll && <RequiredMark />}</span>
              <input ref={employeeInput} name="employeeCount" type="number" min={payroll ? 1 : 0} step={1}
                required={payroll} defaultValue={c?.employeeCount ?? ""} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Hoạt động Xuất - Nhập Khẩu
              </span>
              <select
                value={String(customFieldValues.hasImportExport ?? "CHUA_RO")}
                onChange={(e) => {
                  const val = e.target.value === "true" ? true : e.target.value === "false" ? false : "CHUA_RO";
                  setCustomFieldValues((prev) => ({ ...prev, hasImportExport: val }));
                }}
                className={inputCls}
              >
                <option value="CHUA_RO">Chưa rõ / Cần khảo sát thêm</option>
                <option value="true">Có phát sinh (Hải quan / Thuế XNK)</option>
                <option value="false">Không phát sinh</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Chi nhánh / HĐ Máy tính tiền POS
              </span>
              <select
                value={String(customFieldValues.hasBranchesOrPos ?? "CHUA_RO")}
                onChange={(e) => {
                  const val = e.target.value === "true" ? true : e.target.value === "false" ? false : "CHUA_RO";
                  setCustomFieldValues((prev) => ({ ...prev, hasBranchesOrPos: val }));
                }}
                className={inputCls}
              >
                <option value="CHUA_RO">Chưa rõ / Cần kiểm tra</option>
                <option value="true">Có chi nhánh / HĐ Máy tính tiền (POS)</option>
                <option value="false">Không phát sinh</option>
              </select>
            </label>


            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Tình trạng sổ sách cũ</span>
              <textarea
                name="priorAccountingStatus"
                rows={2}
                defaultValue={c?.priorAccountingStatus ?? ""}
                placeholder="VD: Đã làm đến hết năm 2025, chưa quyết toán thuế..."
                className={inputCls}
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Nợ thuế / Nghĩa vụ tồn</span>
              <textarea
                name="priorTaxObligation"
                rows={2}
                defaultValue={c?.priorTaxObligation ?? ""}
                placeholder="VD: Đang nợ thuế môn bài, đã nộp tờ khai quý trước..."
                className={inputCls}
              />
            </label>
          </div>
        </div>
        <div role="tabpanel" id={`${tabPrefix}-panel-service`} aria-labelledby={`${tabPrefix}-tab-service`} data-customer-tab="service" hidden={activeTab !== "service"}>
          <div className="grid gap-4 sm:grid-cols-2">
            <p className="text-sm text-zinc-600 sm:col-span-2">Trạng thái dịch vụ: <strong>{SERVICE_STATUS_LABEL[c?.serviceStatus ?? "LEAD"]}</strong></p>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Người quản lý<RequiredMark /></span>
              <select name="managerId" defaultValue={c?.managerId ?? ""} className={inputCls} required>
                <option value="">— Chọn quản lý —</option>
                {staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Người phụ trách (chuyên viên)<RequiredMark /></span>
              <select name="assigneeId" defaultValue={c?.assigneeId ?? ""} className={inputCls} required>
                <option value="">— Chọn chuyên viên —</option>
                {staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Người thực hiện (Kế toán dịch vụ)</span>
              <select name="executorId" defaultValue={c?.executorId ?? ""} className={inputCls}>
                <option value="">— Mặc định theo chuyên viên —</option>
                {staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>

            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">Ghi chú nội bộ</span>
              <textarea name="scaleNote" rows={3} defaultValue={c?.scaleNote ?? ""} placeholder="VD: Khách hàng VIP, liên hệ qua Zalo, nhận chứng từ đầu tháng..." className={inputCls} />
            </label>

            {/* Cảnh báo rà soát hồ sơ */}
            <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 p-3 space-y-2 sm:col-span-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  name="needsReview"
                  defaultChecked={c?.needsReview}
                  className="rounded border-zinc-300 text-amber-600 focus:ring-amber-500"
                />
                <span className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Cần rà soát hồ sơ
                </span>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-zinc-500">
                  Lưu ý rà soát
                </span>
                <input
                  name="reviewNote"
                  type="text"
                  defaultValue={c?.reviewNote ?? ""}
                  placeholder="VD: Đối chiếu lại GPKD..."
                  className={inputCls}
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      </div>

      {/* Custom Fields (nếu có) */}
      {customFieldDefinitions.length > 0 && (
        <CustomFieldsFormSection
          definitions={customFieldDefinitions}
          customerType={customerType}
          values={customFieldValues}
          onChange={(key, val) => setCustomFieldValues((prev) => ({ ...prev, [key]: val }))}
        />
      )}

      {/* Hidden input to pass customFields JSON to the Server Action */}
      <input type="hidden" name="customFields" value={JSON.stringify(customFieldValues)} />
    </form>
  );
}
