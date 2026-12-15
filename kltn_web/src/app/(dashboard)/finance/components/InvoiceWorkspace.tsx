"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { InvoiceStatus } from "@prisma/client";
import { ExternalLink, X } from "lucide-react";
import { toast } from "sonner";
import { DateField, MonthField } from "@/components/ui/date-field";
import { erpButtonClass } from "@/components/ui/erp-button";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { formatCurrency } from "@/lib/format";
import { APP_UI } from "@/lib/app-ui";
import { isoToVn } from "@/lib/date-vn";
import { invoiceDraftInputSchema, invoiceDraftSnapshotSchema, type InvoiceDraftInput } from "@/modules/finance/invoice-draft";
import { initialInvoiceFields, invoiceAmounts, type InvoiceWorkspaceData } from "@/modules/finance/invoice-workspace";
import { addInvoiceVat } from "@/modules/finance/invoice-price";
import { invoiceFieldErrors, type InvoiceFieldErrors } from "@/modules/finance/invoice-field-errors";
import { resetInvoiceToDraftAction } from "@/modules/finance/invoice-workflow-actions";
import { confirmWorkspaceInvoiceAction, getInvoicePricingOptionsAction, getInvoiceWorkspaceAction } from "@/modules/finance/invoice-workspace-actions";
import { getInvoiceTransferStatusAction } from "@/modules/finance/bank-transfer-actions";
import { invoiceDataSnapshotSchema, type InvoiceDataSnapshot } from "@/modules/finance/invoice-data";
import { InvoiceStatusBar } from "./InvoiceStatusBar";
import { MisaInvoicePanel } from "./MisaInvoicePanel";
import { RecordPaymentModal, type PaymentInvoice } from "./RecordPaymentModal";
import { InvoiceTransferQrModal, type InvoiceTransferProgress } from "./InvoiceTransferQrModal";
import { invoicePaymentStatus, isInvoiceOverdue, type InvoicePaymentStatus } from "@/modules/finance/invoice-status";

const inputClass = "w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:bg-zinc-50 disabled:text-zinc-600 dark:border-zinc-700 dark:disabled:bg-zinc-900 dark:disabled:text-zinc-300 aria-[invalid=true]:border-red-500 aria-[invalid=true]:focus:ring-red-500";
const paymentLabels: Record<InvoicePaymentStatus, string> = { UNPAID: "Chưa thanh toán", PARTIAL: "Thanh toán một phần", PAID: "Đã thanh toán" };
const tabs = [{ id: "lines", label: "Chi tiết hóa đơn" }, { id: "other", label: "Thông tin khác" }] as const;
type Tab = typeof tabs[number]["id"];
type TextFieldName = "buyerAddress" | "description" | "referenceCode";
type PricingOption = Extract<Awaited<ReturnType<typeof getInvoicePricingOptionsAction>>, { success: true }>["data"][number];

function Field({ name, label, error, children, wide, compact, hideLabel }: { name: keyof InvoiceDraftInput | "taxInvoiceDate"; label: string; error?: string; children: ReactNode; wide?: boolean; compact?: boolean; hideLabel?: boolean }) {
  return <div data-field={name} className={`${compact ? "grid items-start gap-x-3 gap-y-1 sm:grid-cols-[7rem_minmax(0,1fr)]" : "space-y-1"} ${wide ? "sm:col-span-2" : ""} ${error ? "[&_input]:border-red-500 [&_select]:border-red-500 [&_textarea]:border-red-500 [&_button[aria-haspopup]]:border-red-500" : ""}`}>
    <label htmlFor={`invoice-${name}`} className={`${hideLabel ? "sr-only" : "block"} ${compact ? "py-2" : ""} text-xs font-medium text-zinc-600 dark:text-zinc-300`}>{label}</label><div className="min-w-0">{children}</div>
    {error && <p id={`invoice-${name}-error`} role="alert" className={`${compact ? "sm:col-start-2" : ""} text-xs text-red-600 dark:text-red-400`}>{error}</p>}
  </div>;
}

export function InvoiceWorkspace({ data, initialPeriod }: { data: InvoiceWorkspaceData; initialPeriod?: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const cache = useDashboardQueryCache();
  const [invoiceId] = useState(() => data.invoice?.id ?? crypto.randomUUID());
  const [persisted, setPersisted] = useState(Boolean(data.invoice));
  const [fields, setFields] = useState(() => initialInvoiceFields(data, invoiceId, initialPeriod));
  const [status, setStatus] = useState<InvoiceStatus>(data.invoice?.status ?? "DRAFT");
  const [number, setNumber] = useState(data.invoice?.number ?? "");
  const [frozenSnapshot, setFrozenSnapshot] = useState<InvoiceDataSnapshot | null>(() => { const parsed = invoiceDataSnapshotSchema.safeParse(data.invoice?.vatDemo?.snapshot); return parsed.success ? parsed.data : null; });
  const [dirty, setDirty] = useState(false);
  const [working, setWorking] = useState(false);
  const [misaBusy, setMisaBusy] = useState(false);
  const [errors, setErrors] = useState<InvoiceFieldErrors>({});
  const [paymentStep, setPaymentStep] = useState<"method" | "qr" | null>(null);
  const [transferProgress, setTransferProgress] = useState<InvoiceTransferProgress | null>(null);
  const [tab, setTab] = useState<Tab>("lines");
  const [pricing, setPricing] = useState<{ key: string; options: PricingOption[]; blocked?: Array<{ id: string; label: string; reason: string }>; error?: string } | null>(null);
  const [selectedPricing, setSelectedPricing] = useState(fields.contractId || "");
  const [pricingReload, setPricingReload] = useState(0);
  const [misaLocked, setMisaLocked] = useState<boolean | null>(null);
  const [taxInvoiceDate, setTaxInvoiceDate] = useState<string | null>(() => fields.taxInvoiceDate ?? null);
  const [taxDateError, setTaxDateError] = useState("");
  const taxDateTouched = useRef(false);
  const onInvoiceDateLoad = useCallback((date: string | null) => {
    if (date && !taxDateTouched.current) setTaxInvoiceDate(date);
  }, []);
  const onInvoiceDateError = useCallback((message: string) => {
    setTaxDateError(message);
    requestAnimationFrame(() => document.getElementById("invoice-taxInvoiceDate")?.focus());
  }, []);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDateNote, setPreviewDateNote] = useState<string | null>(null);
  const onPreview = useCallback((url: string | null, detail?: { previewDate: string; dateSource: "chosen" | "document" }) => {
    setPreviewUrl(url);
    setPreviewDateNote(detail?.dateSource === "document" ? `Bản xem thử dùng ngày chứng từ ${isoToVn(detail.previewDate)} để minh họa. Ngày lập hóa đơn chưa được chọn.` : null);
  }, []);
  const priceTouched = useRef(false);
  const autoPrice = useRef(!data.invoice);
  const pricingRequest = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const draft = status === "DRAFT";
  const processing = working || misaBusy;
  const readonly = !data.canWrite || !draft;
  const currentCustomer = data.customers.find((item) => item.id === fields.customerId);
  const customer = useMemo(() => currentCustomer && !draft && frozenSnapshot ? { ...currentCustomer, name: frozenSnapshot.buyer.name, taxCode: frozenSnapshot.buyer.taxCode } : currentCustomer, [currentCustomer, draft, frozenSnapshot]);
  const totals = useMemo(() => invoiceAmounts(fields), [fields]);
  const invalidStoredDocument = Boolean(data.invoice?.vatDemo) && !invoiceDataSnapshotSchema.safeParse(data.invoice?.vatDemo?.snapshot).success && !(data.invoice?.status === "DRAFT" && invoiceDraftSnapshotSchema.safeParse(data.invoice?.vatDemo?.snapshot).success);
  const unsupported = data.invoice?.isOpening || (data.invoice?.currency && data.invoice.currency !== "VND") || invalidStoredDocument;
  const invoiceAmount = transferProgress?.amount ?? data.invoice?.amount ?? "0";
  const paidAmount = BigInt(transferProgress?.paidAmount ?? data.invoice?.paidAmount ?? "0");
  const remaining = BigInt(invoiceAmount) - paidAmount;
  const financialState = { status, amount: invoiceAmount, paidAmount, dueDate: data.invoice?.dueDate };
  const paymentStatus = invoicePaymentStatus(financialState);
  const overdue = isInvoiceOverdue(financialState);
  const pricingKey = `${fields.customerId}:${fields.period}`;
  const options = pricing?.key === pricingKey ? pricing.options : [];
  const pricingLoading = Boolean(fields.customerId && pricing?.key !== pricingKey);
  const onTransferProgress = useCallback((progress: InvoiceTransferProgress) => {
    if (progress.paidAmount !== data.invoice?.paidAmount) cache?.invalidate("finance", "calendar");
    setTransferProgress(progress);
    setStatus(progress.status);
    // Refreshing the server page here would change its key and close QR on a partial payment.
    // Keep the live amounts locally; refresh the authoritative page when QR is closed.
  }, [cache, data.invoice?.paidAmount]);

  useEffect(() => {
    if (!dirty && !processing) return;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, processing]);

  useEffect(() => {
    if (!previewUrl || window.matchMedia("(min-width: 1280px)").matches) return;
    previewRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [previewUrl]);

  useEffect(() => {
    if (!fields.customerId || !draft || !data.canWrite) return;
    let active = true;
    const request = ++pricingRequest.current;
    getInvoicePricingOptionsAction(fields.customerId, fields.period).then((result) => {
      if (!active || request !== pricingRequest.current) return;
      setPricing({ key: pricingKey, options: result.success ? result.data : [], blocked: result.success ? result.blocked : [], error: result.success ? undefined : result.error });
      if (result.success && result.data.length === 1 && autoPrice.current && !priceTouched.current) {
        const option = result.data[0];
        autoPrice.current = false;
        setSelectedPricing(option.id);
        setFields((previous) => ({ ...previous, contractId: option.contractId ?? null, description: option.description, netAmount: option.netAmount, amount: addInvoiceVat(BigInt(option.netAmount), option.vatPercent).gross.toString(), vatPercent: option.vatPercent }));
        setDirty(true); setPreviewUrl(null);
      }
    }).catch(() => { if (active && request === pricingRequest.current) setPricing({ key: pricingKey, options: [], error: "Không thể lấy giá hợp đồng. Vui lòng thử tải lại." }); });
    return () => { active = false; };
  }, [fields.customerId, fields.period, draft, data.canWrite, persisted, pricingKey, pricingReload]);

  function changePricingContext(customerId: string, period: string) {
    if (customerId === fields.customerId && period === fields.period) return;
    pricingRequest.current++;
    priceTouched.current = false; autoPrice.current = true;
    setSelectedPricing(""); setPricing(null);
    taxDateTouched.current = true;
    setTaxInvoiceDate(""); setTaxDateError("");
    const selected = data.customers.find(item => item.id === customerId);
    setFields(previous => ({ ...previous, customerId, period,
      buyerAddress: customerId === previous.customerId ? previous.buyerAddress : selected?.address ?? "",
      contractId: null, description: "", netAmount: "", amount: "", vatPercent: 8, taxInvoiceDate: "",
    }));
    setDirty(true); setErrors({}); setPreviewUrl(null);
  }

  function selectPricing(value: string) {
    priceTouched.current = true; autoPrice.current = false;
    setSelectedPricing(value); setDirty(true); setPreviewUrl(null);
    setErrors(previous => ({ ...previous, contractId: undefined, description: undefined, netAmount: undefined, vatPercent: undefined }));
    const option = options.find(item => item.id === value);
    setFields(previous => option ? { ...previous, contractId: option.contractId ?? null, description: option.description,
      netAmount: option.netAmount, amount: addInvoiceVat(BigInt(option.netAmount), option.vatPercent).gross.toString(), vatPercent: option.vatPercent,
    } : { ...previous, contractId: null, description: "", netAmount: "", amount: "" });
  }

  function currentFieldErrors() {
    const next = invoiceFieldErrors(fields, true, customer?.taxCode);
    if (fields.customerId) {
      const option = options.find(item => item.id === selectedPricing);
      if (pricingLoading) next.contractId = "Đang lấy hợp đồng. Vui lòng chờ.";
      else if (pricing?.error) next.contractId = pricing.error;
      else if (!option) next.contractId = "Vui lòng chọn hợp đồng đủ điều kiện trong kỳ phí.";
      else if (fields.amount !== addInvoiceVat(BigInt(option.netAmount), option.vatPercent).gross.toString() || fields.vatPercent !== option.vatPercent || (fields.netAmount !== undefined && fields.netAmount !== option.netAmount)) next.contractId = "Giá hoặc VAT đã thay đổi. Chọn lại hợp đồng để cập nhật.";
      else if (fields.description !== option.description) next.contractId = "Chọn lại hợp đồng để cập nhật nội dung dịch vụ.";
    }
    return next;
  }

  function update<K extends keyof InvoiceDraftInput>(key: K, value: InvoiceDraftInput[K]) {
    if (key === "description") { priceTouched.current = true; autoPrice.current = false; }
    setFields((previous) => ({ ...previous, [key]: value })); setDirty(true); setPreviewUrl(null);
    setErrors((previous) => ({ ...previous, [key]: undefined }));
  }

  function showErrors(next: InvoiceFieldErrors) {
    setErrors(next);
    const name = next.contractId ? "contractId" : Object.keys(next)[0] as keyof InvoiceDraftInput | undefined;
    if (!name) return;
    setTab(["referenceCode", "note"].includes(name) ? "other" : "lines");
    requestAnimationFrame(() => {
      const element = formRef.current?.querySelector<HTMLElement>(`[data-field="${name}"] input:not([type=hidden]):not(:disabled),[data-field="${name}"] select:not(:disabled),[data-field="${name}"] textarea:not(:disabled),[data-field="${name}"] button:not(:disabled),[data-field="${name}"] a`);
      element?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); element?.focus({ preventScroll: true });
    });
  }

  function draftForPreview() {
    if (readonly || unsupported) return null;
    const nextErrors = currentFieldErrors();
    if (Object.keys(nextErrors).length) { showErrors(nextErrors); return null; }
    setErrors({});
    return invoiceDraftInputSchema.parse({ ...fields, taxInvoiceDate: taxInvoiceDate ?? "" });
  }

  async function confirmInvoice() {
    if (processing || readonly || unsupported) return;
    const nextErrors = currentFieldErrors();
    if (Object.keys(nextErrors).length) { showErrors(nextErrors); return; }
    const parsed = invoiceDraftInputSchema.parse({ ...fields, taxInvoiceDate: taxInvoiceDate ?? "" });
    if (!await confirm({ title: "Xác nhận hóa đơn?", description: `Ghi nhận khoản phải thu ${formatCurrency(BigInt(fields.amount))}, cấp mã chứng từ nội bộ và khóa dữ liệu. Chưa phát hành hóa đơn VAT và chưa ghi thu tiền.`, confirmLabel: "Xác nhận" })) return;
    setWorking(true); setErrors({});
    let confirmed = false;
    try {
      const result = await confirmWorkspaceInvoiceAction(parsed);
      if (!result.success) { if (result.fieldErrors) { showErrors(result.fieldErrors); return; } throw new Error(result.error); }
      cache?.invalidate("finance", "calendar");
      confirmed = true; setPersisted(true); setFields(parsed);
      setStatus(result.data.status); setNumber(result.data.number); setDirty(false); setTransferProgress(null); setPreviewUrl(null);
      const current = await getInvoiceWorkspaceAction(invoiceId);
      if (current.success) { const stored = invoiceDataSnapshotSchema.safeParse(current.data.invoice?.vatDemo?.snapshot); if (stored.success) setFrozenSnapshot(stored.data); setFields(initialInvoiceFields(current.data, invoiceId)); }
      toast.success("Đã xác nhận hóa đơn.");
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Không thể xác nhận hóa đơn"); }
    finally { setWorking(false); if (confirmed && !persisted) router.replace(`/finance/invoices/${encodeURIComponent(invoiceId)}`); else if (confirmed) router.refresh(); }
  }

  async function resetToDraft() {
    if (processing || !data.canWrite || draft || paidAmount !== 0n || misaLocked !== false) return;
    if (!await confirm({ title: "Đặt lại hóa đơn thành nháp?", description: "Khoản phải thu sẽ được gỡ khỏi báo cáo cho đến khi bạn xác nhận lại. Giữ nguyên số hóa đơn và lịch sử; không xóa hay hoàn tác khoản thu.", confirmLabel: "Đặt lại thành nháp" })) return;
    setWorking(true);
    try {
      const result = await resetInvoiceToDraftAction({ invoiceId });
      if (!result.success) throw new Error(result.error);
      cache?.invalidate("finance", "calendar");
      setStatus("DRAFT"); setFrozenSnapshot(null); setDirty(false); setErrors({}); setTransferProgress(null); setPreviewUrl(null);
      const current = await getInvoiceWorkspaceAction(invoiceId);
      if (current.success) setFields(initialInvoiceFields(current.data, invoiceId));
      toast.success("Đã đặt lại thành nháp. Hãy xác nhận lại sau khi sửa.");
      router.refresh();
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Không thể đặt lại thành nháp"); }
    finally { setWorking(false); }
  }

  const paymentInvoice: PaymentInvoice | null = data.invoice && !draft ? { id: invoiceId, customerId: data.invoice.customerId, number, period: data.invoice.period, amount: Number(invoiceAmount), paidAmount: Number(paidAmount) } : null;
  const accessibility = (name: keyof InvoiceDraftInput) => ({ id: `invoice-${name}`, "aria-invalid": Boolean(errors[name]) || undefined, "aria-describedby": errors[name] ? `invoice-${name}-error` : undefined });
  const text = (name: TextFieldName, label: string, maxLength = 300, wide = false, compact = false) => <Field name={name} label={label} error={errors[name]} wide={wide} compact={compact}>{readonly ? <p id={`invoice-${name}`} className="break-words py-2 text-sm">{fields[name] || "—"}</p> : <input {...accessibility(name)} value={fields[name]} onChange={(event) => update(name, event.target.value)} maxLength={maxLength} className={inputClass} />}</Field>;

  return <div className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-semibold">Hóa đơn khách hàng</h1><span className="text-xs text-zinc-500">{dirty ? "Có thay đổi chưa lưu" : persisted ? "Đã lưu" : "Bản nháp mới · Chưa lưu"}</span></div>
    <div className={previewUrl ? "grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "min-w-0"}>
    <div className="min-w-0 overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-2">
          {draft && !readonly && !unsupported && <button type="button" disabled={processing || pricingLoading || !options.some(option => option.id === selectedPricing)} aria-busy={working} onClick={() => void confirmInvoice()} className={erpButtonClass("primary", "sm")}>{working ? "Đang xác nhận…" : APP_UI.invoiceConfirm.label}</button>}
          {!draft && data.canPay && remaining > 0n && paymentInvoice && !unsupported && <button type="button" disabled={processing} onClick={() => setPaymentStep("method")} className={erpButtonClass("primary", "sm")}>{APP_UI.paymentRegister.label}</button>}
          {(persisted || (draft && data.canWrite)) && <MisaInvoicePanel key={`${invoiceId}:${draft ? "draft" : "posted"}`} invoiceId={invoiceId} invoiceDate={taxInvoiceDate ?? ""} onInvoiceDateLoad={onInvoiceDateLoad} onInvoiceDateError={onInvoiceDateError} persisted={persisted} canWrite={data.canWrite} blocked={(!draft && dirty) || processing || Boolean(unsupported)} canPublish={!draft} getDraft={draft ? draftForPreview : undefined} onBusyChange={setMisaBusy} onPublicationLockChange={setMisaLocked} onPreview={onPreview} />}
          {!draft && data.canWrite && paidAmount === 0n && !unsupported && misaLocked !== true && <button type="button" onClick={() => void resetToDraft()} disabled={processing || misaLocked === null} className={erpButtonClass("neutral", "sm")}>Đặt lại thành nháp</button>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">{paymentStatus && <span className="rounded-full bg-zinc-100 px-2 py-1 text-xs font-semibold dark:bg-zinc-800">{paymentLabels[paymentStatus]}</span>}{overdue && <span className="rounded-full bg-red-50 px-2 py-1 text-xs font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">Quá hạn thanh toán</span>}<InvoiceStatusBar status={status} /></div>
      </div>
      {unsupported ? <p role="alert" className="p-6 text-sm text-red-600">{data.invoice?.isOpening ? "Số dư đầu kỳ không phải hóa đơn bán dịch vụ." : invalidStoredDocument ? "Dữ liệu hóa đơn đã lưu không hợp lệ. Cần kiểm tra trước khi tiếp tục." : "Hiện chỉ hỗ trợ hóa đơn VND."}</p> : <div className="relative min-w-0">
        {paymentStatus === "PAID" && <div role="status" className="pointer-events-none absolute right-0 top-0 z-10 h-36 w-36 overflow-hidden"><div className="absolute -right-12 top-8 w-48 rotate-45 bg-brand-600 py-2 text-center text-[11px] font-bold uppercase tracking-wide text-white shadow-md">Đã thanh toán</div></div>}
        <div className="min-w-0 overflow-y-auto p-4 sm:p-6">
          <div className={`mb-5 ${paymentStatus === "PAID" ? "pr-20 sm:pr-24" : ""}`}><p className="text-xs font-medium text-zinc-500">Chứng từ công nợ</p><h2 className="mt-1 break-words text-2xl font-semibold tracking-tight sm:text-3xl">{number && !number.startsWith("DRAFT-") ? number : "Nháp"}</h2></div>
          <form ref={formRef} noValidate onSubmit={(event) => { event.preventDefault(); void confirmInvoice(); }} className="space-y-5">
            <fieldset disabled={!data.canWrite || processing} className="grid min-w-0 items-start gap-5 md:grid-cols-2 md:gap-x-8">
              <div className="min-w-0 space-y-2">
              <Field name="customerId" label="Khách hàng *" error={errors.customerId} compact>
                {readonly && customer ? <Link id="invoice-customerId" href={`/customers/${encodeURIComponent(customer.id)}`} target="_blank" rel="noopener noreferrer" className="block break-words py-2 text-sm font-medium text-brand-700 hover:underline dark:text-brand-400">{customer.name}</Link> : <select {...accessibility("customerId")} value={fields.customerId} disabled={!draft} onChange={(event) => changePricingContext(event.target.value, fields.period)} className={inputClass}><option value="">Chọn khách hàng...</option>{data.customers.map((item) => <option key={item.id} value={item.id}>{item.id === customer?.id ? customer.name : item.name} ({item.id === customer?.id ? customer.taxCode : item.taxCode})</option>)}</select>}
                {customer && <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500"><span>MST: {customer.taxCode || "Chưa có"}</span>{!readonly && <Link href={`/customers/${encodeURIComponent(customer.id)}`} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline dark:text-brand-400">Hồ sơ khách hàng</Link>}</div>}
              </Field>
              {!readonly && <Field name="contractId" label="Hợp đồng *" error={errors.contractId} compact>
                <select {...accessibility("contractId")} aria-describedby={errors.contractId ? "invoice-contractId-error invoice-pricing-help" : "invoice-pricing-help"}
                  value={selectedPricing} disabled={!fields.customerId || pricingLoading} onChange={event => selectPricing(event.target.value)} className={inputClass}>
                  <option value="">{!fields.customerId ? "Chọn khách hàng trước" : pricingLoading ? "Đang tải hợp đồng..." : "Chọn hợp đồng..."}</option>
                  {selectedPricing && !options.some(option => option.id === selectedPricing) && <option value={selectedPricing}>Hợp đồng đã lưu · cần kiểm tra điều kiện</option>}
                  {options.map(option => <option key={option.id} value={option.id}>{option.label} · {formatCurrency(BigInt(option.netAmount))} · VAT {option.vatPercent}%</option>)}
                </select>
                <div id="invoice-pricing-help" className="mt-1 text-xs text-zinc-500">
                  {!fields.customerId ? "Chọn khách hàng để xem hợp đồng và dịch vụ phù hợp với kỳ phí." : pricingLoading ? <span role="status">Đang lấy giá dịch vụ...</span> : pricing?.error ? <span role="alert">{pricing.error} <button type="button" onClick={() => { setPricing(null); setPricingReload(value => value + 1); }} className="text-brand-700 underline">Tải lại</button></span>
                    : !options.length ? "Chưa có hợp đồng đủ điều kiện trong kỳ. Kiểm tra hiệu lực, chu kỳ thanh toán và phí trên hợp đồng."
                    : !selectedPricing ? `Có ${options.length} lựa chọn. Chọn một hợp đồng / dịch vụ để điền nội dung, đơn giá và VAT.`
                    : "Đơn giá chưa thuế và VAT được lấy từ hợp đồng / dịch vụ đã chọn."}
                </div>
              </Field>}
              {!readonly && pricing?.key === pricingKey && !pricingLoading && <div className="space-y-1 text-xs text-zinc-500 sm:pl-[7.75rem]">
                {pricing.blocked?.map(item => <p key={item.id}><Link href={`/contracts/${encodeURIComponent(item.id)}`} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">{item.label}</Link>: {item.reason}</p>)}
                {fields.customerId && !options.length && <Link href="/contracts" target="_blank" rel="noopener noreferrer" className="inline-block text-brand-700 underline">Kiểm tra hợp đồng khách hàng</Link>}
              </div>}
              {text("buyerAddress", "Địa chỉ *", 300, false, true)}
              </div>
              <div className="min-w-0 space-y-2">
              <Field name="issueDate" label="Ngày chứng từ *" error={errors.issueDate} compact>{readonly ? <p className="py-2 text-sm">{isoToVn(fields.issueDate) || "—"}</p> : <DateField strictInput id="invoice-issueDate" value={fields.issueDate} onChange={(value) => update("issueDate", value)} disabled={!draft || processing} invalid={Boolean(errors.issueDate)} describedBy={errors.issueDate ? "invoice-issueDate-error" : undefined} />}</Field>
              <Field name="taxInvoiceDate" label="Ngày lập hóa đơn" error={taxDateError} compact>{!data.canWrite || misaLocked === true ? <p id="invoice-taxInvoiceDate" className="py-2 text-sm">{isoToVn(taxInvoiceDate ?? "") || "—"}</p> : <DateField strictInput id="invoice-taxInvoiceDate" value={taxInvoiceDate ?? ""} onChange={value => { taxDateTouched.current = true; setTaxInvoiceDate(value); setTaxDateError(""); setPreviewUrl(null); }} disabled={processing || misaLocked === null} invalid={Boolean(taxDateError)} describedBy={taxDateError ? "invoice-taxInvoiceDate-error" : undefined} />}</Field>
              <Field name="dueDate" label="Hạn thanh toán *" error={errors.dueDate} compact>{readonly ? <p className="py-2 text-sm">{isoToVn(fields.dueDate) || "—"}</p> : <DateField strictInput id="invoice-dueDate" value={fields.dueDate} onChange={(value) => update("dueDate", value)} disabled={!draft || processing} invalid={Boolean(errors.dueDate)} describedBy={errors.dueDate ? "invoice-dueDate-error" : undefined} />}</Field>
              <Field name="period" label="Kỳ phí *" error={errors.period} compact>{readonly ? <p className="py-2 text-sm">{fields.period.split("-").reverse().join("/")}</p> : <><MonthField id="invoice-period" value={fields.period} onChange={value => changePricingContext(fields.customerId, value)} disabled={!draft || processing} invalid={Boolean(errors.period)} describedBy={errors.period ? "invoice-period-error" : undefined} />{fields.period && !/^\d{4}-(0[1-9]|1[0-2])$/.test(fields.period) && <p className="mt-1 text-xs text-amber-700">Kỳ phí đã lưu: {fields.period}. Biểu mẫu hiện chỉ hỗ trợ chọn tháng.</p>}</>}</Field>
              </div>
            </fieldset>
            <div>
              <div role="tablist" aria-label="Thông tin hóa đơn" className="flex overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">{tabs.map((item, index) => <button key={item.id} type="button" role="tab" id={`invoice-tab-${item.id}`} aria-controls={`invoice-panel-${item.id}`} aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} onClick={() => setTab(item.id)} onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; event.preventDefault();
                const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
                setTab(tabs[next].id); document.getElementById(`invoice-tab-${tabs[next].id}`)?.focus();
              }} className={`shrink-0 border-x border-t px-4 py-3 text-sm focus-visible:outline-brand-500 ${tab === item.id ? "border-zinc-200 border-t-brand-600 bg-white text-brand-700 dark:border-zinc-800 dark:border-t-brand-400 dark:bg-zinc-950 dark:text-brand-400" : "border-transparent text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-900"}`}>{item.label}</button>)}</div>
              <div role="tabpanel" id="invoice-panel-lines" aria-labelledby="invoice-tab-lines" hidden={tab !== "lines"} className="space-y-3 pt-3">
                <fieldset disabled={readonly || processing} className="min-w-0 space-y-4">
                  <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <table aria-label="Chi tiết dịch vụ hóa đơn" className="w-full min-w-[760px] table-fixed text-sm">
                      <colgroup><col /><col className="w-14" /><col className="w-14" /><col className="w-40" /><col className="w-24" /><col className="w-36" /></colgroup>
                      <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900"><tr><th scope="col" className="px-3 py-3">Dịch vụ</th><th scope="col" className="px-2 py-3 text-right">SL</th><th scope="col" className="px-2 py-3">ĐVT</th><th scope="col" className="px-3 py-3 text-right">Đơn giá chưa thuế</th><th scope="col" className="px-3 py-3">VAT</th><th scope="col" className="px-3 py-3 text-right">Thành tiền</th></tr></thead>
                      <tbody><tr className="align-top">
                        <td className="p-3">
                          <Field name="description" label="Tên dịch vụ *" error={errors.description} hideLabel>
                            <p id="invoice-description" className="min-h-9 whitespace-pre-wrap break-words py-2">{fields.description || <span className="text-zinc-400">Chọn hợp đồng ở phía trên</span>}</p>
                          </Field>
                        </td>
                        <td className="px-2 py-5 text-right tabular-nums">1</td><td className="px-2 py-5">Gói</td>
                        <td className="p-3"><Field name="netAmount" label="Đơn giá chưa thuế (VND)" error={errors.netAmount} hideLabel><p id="invoice-netAmount" className="min-h-9 py-2 text-right tabular-nums">{formatCurrency(BigInt(totals?.net ?? "0"))}</p></Field></td>
                        <td className="p-3"><Field name="vatPercent" label="Thuế suất VAT" error={errors.vatPercent} hideLabel><p id="invoice-vatPercent" className="min-h-9 py-2">{totals && fields.amount ? `${fields.vatPercent}%` : "—"}</p></Field></td>
                        <td className="px-3 py-5 text-right tabular-nums">{formatCurrency(BigInt(totals?.net ?? "0"))}</td>
                      </tr></tbody>
                    </table>
                  </div>
                </fieldset>
                {totals && <div className="ml-auto w-full max-w-xs space-y-2 pt-3 text-sm tabular-nums"><div className="flex justify-between gap-4"><span>Tiền trước thuế</span><span>{formatCurrency(BigInt(totals.net))}</span></div><div className="flex justify-between gap-4"><span>VAT{fields.amount ? ` (${totals.vatPercent}%)` : ""}</span><span>{formatCurrency(BigInt(totals.vat))}</span></div><div className="flex justify-between gap-4 border-t pt-2 font-bold"><span>Tổng thanh toán</span><span>{formatCurrency(BigInt(totals.gross))}</span></div></div>}
                {!draft && <div className="ml-auto w-full max-w-xs space-y-2 border-t pt-3 text-sm tabular-nums"><div className="flex justify-between"><span>Đã thu</span><span>{formatCurrency(paidAmount)}</span></div><div className="flex justify-between font-semibold"><span>Còn phải thu</span><span>{formatCurrency(remaining > 0n ? remaining : 0n)}</span></div></div>}
              </div>
              <div role="tabpanel" id="invoice-panel-other" aria-labelledby="invoice-tab-other" hidden={tab !== "other"} className="space-y-5 pt-5">
                <dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-xs text-zinc-500">Người lập hóa đơn</dt><dd className="mt-1 font-semibold">{data.creator?.name || "Chưa ghi nhận"}</dd>{data.creator?.email && <dd className="text-xs text-zinc-500">{data.creator.email}</dd>}</div><div><dt className="text-xs text-zinc-500">Thời điểm tạo</dt><dd className="mt-1">{data.invoice?.createdAt ? new Date(data.invoice.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "Chưa lưu"}</dd></div></dl>
                <fieldset disabled={readonly || processing || !draft} className="min-w-0 space-y-4">{text("referenceCode", "Mã tham chiếu", 100)}<Field name="note" label="Ghi chú" error={errors.note}>{readonly ? <p className="whitespace-pre-wrap break-words text-sm">{fields.note || "—"}</p> : <textarea {...accessibility("note")} value={fields.note} onChange={(event) => update("note", event.target.value)} rows={3} maxLength={2000} className={inputClass} />}</Field></fieldset>
              </div>
            </div>
          </form>
        </div>
      </div>}
    </div>
    {previewUrl && <aside ref={previewRef} id="invoice-document-preview" aria-label="Bản xem trước hóa đơn" className="flex h-[75dvh] min-h-96 min-w-0 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 xl:sticky xl:top-3 xl:h-[calc(100dvh-7rem)]">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950"><h2 className="text-sm font-medium">Xem trước hóa đơn</h2><div className="flex items-center gap-1"><a href={previewUrl} target="_blank" rel="noopener noreferrer" aria-label="Mở bản xem trước trong tab mới" title="Mở tab mới" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 focus-visible:outline-brand-500 dark:hover:bg-zinc-800"><ExternalLink className="h-4 w-4" /></a><button type="button" onClick={() => setPreviewUrl(null)} aria-label="Đóng bản xem trước" title="Đóng bản xem trước" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 focus-visible:outline-brand-500 dark:hover:bg-zinc-800"><X className="h-4 w-4" /></button></div></div>
      {previewDateNote && <p role="status" className="border-b border-zinc-200 bg-brand-50 px-3 py-2 text-xs text-brand-700">{previewDateNote}</p>}
      <iframe key={previewUrl} src={previewUrl} title="Bản xem trước hóa đơn MISA" referrerPolicy="no-referrer" className="min-h-0 w-full flex-1 border-0" />
    </aside>}
    </div>
    {paymentStep === "method" && paymentInvoice && <RecordPaymentModal isOpen onClose={() => setPaymentStep(null)} customers={data.customers} invoice={paymentInvoice} onBankTransfer={() => setPaymentStep("qr")} onSuccess={() => {
      cache?.invalidate("finance", "calendar");
      setTransferProgress(null); router.refresh();
      void getInvoiceTransferStatusAction({ invoiceId }).then((result) => { if (result.success) onTransferProgress(result.data); }).catch(() => { /* The refreshed page remains authoritative if the status request fails. */ });
    }} />}
    {paymentStep === "qr" && data.invoice && <InvoiceTransferQrModal invoiceId={invoiceId} initialProgress={{ amount: invoiceAmount, paidAmount: paidAmount.toString(), status }} onClose={() => { setPaymentStep(null); router.refresh(); }} onProgress={onTransferProgress} />}
  </div>;
}
