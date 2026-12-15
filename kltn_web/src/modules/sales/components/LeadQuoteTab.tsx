"use client";

import { confirmServiceWarning } from "../lib/confirm-service-warning";

import { calculateQuoteTotals } from "@/lib/sales/quote-totals";

import { Fragment, useState } from "react";
import { Plus, Trash2, Save, Download, FileText, RefreshCw, ChevronDown, ChevronUp, Send } from "lucide-react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { saveQuoteAction, getQuoteExportContextAction } from "../quote-actions";
import { GenerateQuoteConfirmModal } from "./GenerateQuoteConfirmModal";
import { prepareQuoteEmailAction } from "../quote-email-actions";
import type { QuoteEmailPreview } from "../quote-email";
import { SendQuoteDialog } from "./SendQuoteDialog";
import { useCustomerServicesHistory } from "./CustomerServicesSummaryCard";
import { toast } from "sonner";
import { MoneyInput } from "@/components/common/MoneyInput";
import { ServiceLineInput } from "@/components/ui/service-line-input";
import { isQuoteLocked, lockedQuoteMessage } from "../lib/quote-policy";
import { classifyQuoteService } from "../lib/quote-tax-period";
import { getQuoteSendIssue } from "../lib/quote-readiness";
import type { SerializedLead } from "./LeadCard";
import type { QuoteItem, ServiceCatalogItem } from "./QuoteItemsFormSection";

const lineInputCls = "min-h-9 w-full min-w-0 rounded border border-transparent bg-transparent px-2 py-2 text-sm text-zinc-900 transition-colors hover:border-zinc-200 focus:border-brand-500 focus:bg-white focus:outline-none disabled:opacity-60";
const detailInputCls = "w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none disabled:opacity-60";
const money = (value: number) => new Intl.NumberFormat("vi-VN").format(value) + "\u00a0₫";

export function LeadQuoteTab({ lead, catalog, items, onItemsChange, vatPercent, onVatChange,
  discountPercent, onDiscountChange, paymentTerms, onPaymentTermsChange, canQuote,
  disabled = false, onBusyChange, onSaved, unsavedSection = null, onOpenPrerequisites }: {
  lead: SerializedLead;
  catalog: ServiceCatalogItem[];
  items: QuoteItem[];
  onItemsChange: (items: QuoteItem[]) => void;
  vatPercent: number;
  onVatChange: (value: number) => void;
  discountPercent: number;
  onDiscountChange: (value: number) => void;
  paymentTerms: string;
  onPaymentTermsChange: (value: string) => void;
  canQuote: boolean;
  disabled?: boolean;
  onBusyChange: (busy: boolean) => void;
  onSaved: () => Promise<void>;
  unsavedSection?: "essential" | "tax" | null;
  onOpenPrerequisites?: (section: "essential" | "tax") => void;
}) {
  const [serverLocked, setServerLocked] = useState(false);
  const locked = !canQuote || serverLocked || isQuoteLocked(lead.status);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isPreparingEmail, setIsPreparingEmail] = useState(false);
  const [emailPreview, setEmailPreview] = useState<QuoteEmailPreview | null>(null);
  const busy = isSaving || isExporting || isPreparingEmail || emailPreview !== null;
  const editingDisabled = busy || locked || disabled;
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const [exportContext, setExportContext] = useState<Awaited<ReturnType<typeof getQuoteExportContextAction>> | null>(null);
  
  // Track expanded state of each item row for editing detailed fields
  const [expandedRows, setExpandedRows] = useState<Record<number, boolean>>({});
  const [cancelIndex, setCancelIndex] = useState<number | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const handleAddItem = () => {
    if (editingDisabled) return;
    setFocusLine(items.length);
    onItemsChange([
      ...items,
      {
        serviceName: "",
        billingType: "ONEOFF",
        status: "ACTIVE",
        quantity: 1,
        unitPrice: 0,
        amount: 0,
        scopeIncluded: "",
        scopeExcluded: "",
        applicablePeriod: "",
        documentVolume: "",
      },
    ]);
  };

  const handleRemoveItem = (index: number) => {
    if (editingDisabled) return;
    if (["QUOTED", "WAITING_SIGN"].includes(lead.status) && items[index].id) {
      setCancelIndex(index);
      setCancelReason("");
      return;
    }
    setFocusLine(null);
    onItemsChange(items.filter((_, i) => i !== index));
    setExpandedRows((prev) => Object.fromEntries(Object.entries(prev).flatMap(([key, value]) => {
      const row = Number(key);
      return row === index ? [] : [[row > index ? row - 1 : row, value]];
    })));
  };

  const history = useCustomerServicesHistory(lead.linkedCustomerId ?? "");

  const handleSelectCatalogService = (index: number, catalogId: string): boolean => {
    if (editingDisabled) return false;
    const found = catalog.find((c) => c.id === catalogId);
    if (!found) return false;
    if (items[index].serviceCatalogId === found.id) {
      handleUpdateItem(index, "serviceName", found.name);
      return true;
    }
    const previous = history?.history?.services.find((service) => service.serviceCatalog.code === found.code);
    const isYearly = found.code === "KT-BCTC-QTN" || found.serviceType === "YEARLY";
    if (previous?.status === "ACTIVE" && found.serviceType === "RECURRING") {
      toast.error("Khách hàng đang sử dụng dịch vụ này. Hãy lập phụ lục nếu cần điều chỉnh đơn giá.");
      return false;
    }
    if (previous?.status === "PAUSED") toast.info("Dịch vụ đang tạm ngưng. Kiểm tra giá tham chiếu khi đề xuất tái kích hoạt.");

    onItemsChange(
      items.map((it, i) => {
        if (i !== index) return it;
        const unitPrice = previous?.status === "PAUSED" && previous.negotiatedPrice !== null
          ? Number(previous.negotiatedPrice) : found.basePrice;
        const amount = unitPrice * it.quantity;
        
        const kind = classifyQuoteService({ serviceName: found.name }, found);
        const initialBilling = isYearly || kind === "YEARLY" ? "DINH_KY_NAM"
          : kind === "THANG" ? "DINH_KY_THANG" : kind === "QUY" ? "DINH_KY_QUY" : "ONEOFF";
        return {
          ...it,
          serviceCatalogId: found.id,
          serviceName: found.name,
          unitPrice,
          amount,
          billingType: initialBilling,
          applicablePeriod: "",
          documentVolume: "",
          scopeIncluded: "",
          scopeExcluded: "",
        };
      })
    );
    // Auto-expand row when selecting service to let them customize details
    setExpandedRows(prev => ({ ...prev, [index]: true }));
    return true;
  };

  const handleUpdateItem = (
    index: number,
    field: keyof QuoteItem,
    value: string | number
  ) => {
    if (editingDisabled) return;
    onItemsChange(
      items.map((it, i) => {
        if (i !== index) return it;
        const updated = { ...it, [field]: value };
        if (field === "quantity" || field === "unitPrice") {
          updated.amount = Number(updated.quantity) * Number(updated.unitPrice);
        }
        return updated;
      })
    );
  };

  // Financial Calculations
  const activeItems = items.filter((item) => item.status !== "REMOVED");
  const subtotal = activeItems.reduce((sum, it) => sum + it.amount, 0);
  const { discountAmount, vatAmount, grandTotal } = calculateQuoteTotals(subtotal, discountPercent, vatPercent);
  const sendIssue = getQuoteSendIssue({ lead, items, catalog, vatPercent, discountPercent, unsavedSection });

  const persistQuote = async (notify = true) => {
    try {
      const res = await confirmServiceWarning((warning) => saveQuoteAction(lead.id, {
        confirmedServiceWarning: warning,
        items,
        vatPercent,
        discountPercent,
        paymentTerms,
        grandTotal,
      }));
      if (res.success) {
        if (notify) toast.success(res.message);
        await onSaved();
        return true;
      } else {
        toast.error(res.error || "Không thể lưu báo giá");
        if ("code" in res && res.code === "QUOTE_LOCKED") {
          setServerLocked(true);
          setExportContext(null);
          await onSaved();
        }
      }
    } catch {
      toast.error("Không thể kết nối đến máy chủ");
    }
    return false;
  };

  const handleSaveQuote = async () => {
    if (editingDisabled) return;
    setIsSaving(true);
    onBusyChange(true);
    try {
      await persistQuote();
    } finally {
      setIsSaving(false);
      onBusyChange(false);
    }
  };

  const handlePrepareEmail = async () => {
    if (!canQuote || busy || disabled || sendIssue) return;
    setIsPreparingEmail(true);
    onBusyChange(true);
    try {
      if (!locked && !await persistQuote(false)) return;
      const result = await prepareQuoteEmailAction(lead.id);
      if (!result.success) { toast.error(result.error); return; }
      setEmailPreview(result.data);
    } catch {
      toast.error("Không thể chuẩn bị email báo giá. Vui lòng thử lại.");
    } finally {
      setIsPreparingEmail(false);
      onBusyChange(false);
    }
  };

  const handleExportDocx = async () => {
    if (!canQuote || busy || disabled) return;
    setIsExporting(true);
    onBusyChange(true);
    try {
      setExportContext(await getQuoteExportContextAction(lead.id));
    } catch {
      toast.error("Không thể tải tài khoản nhận thanh toán.");
    } finally {
      setIsExporting(false);
      onBusyChange(false);
    }
  };

  const toggleExpandRow = (idx: number) => {
    setExpandedRows(prev => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <div className="space-y-5">
      {exportContext && <GenerateQuoteConfirmModal context={exportContext} items={activeItems} vatPercent={vatPercent}
        discountPercent={discountPercent} grandTotal={grandTotal} paymentTerms={paymentTerms}
        onClose={() => setExportContext(null)} />}
      {emailPreview && <SendQuoteDialog preview={emailPreview} onClose={() => {
        setEmailPreview(null);
        onBusyChange(false);
      }} />}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!locked && <button
            type="button"
            onClick={handleSaveQuote}
            disabled={busy || disabled}
            className="flex items-center gap-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-all disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>Lưu báo giá</span>
          </button>}

          {canQuote && <Link
            href="/sales/mau-bieu"
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-50"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            Quản lý mẫu báo giá
          </Link>}

          {canQuote && <button type="button" onClick={handlePrepareEmail} disabled={busy || disabled || !!sendIssue}
            aria-describedby={sendIssue ? "quote-send-requirements" : undefined}
            title={sendIssue?.message ?? "Lưu báo giá và kiểm tra email người nhận trước khi gửi"}
            className="inline-flex items-center gap-2 rounded-lg border border-brand-300 bg-white px-4 py-2.5 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40">
            {isPreparingEmail ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Gửi báo giá
          </button>}

          <button
            type="button"
            onClick={handleExportDocx}
            disabled={!canQuote || busy || disabled}
            className="flex items-center gap-2 rounded-lg bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-semibold text-sm px-5 py-2.5   transition-all disabled:opacity-50 cursor-pointer"
          >
            {isExporting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            <span>Xuất DOCX</span>
          </button>
        </div>
      </div>

      {canQuote && sendIssue && <div id="quote-send-requirements" role="status" className="flex flex-wrap items-center justify-end gap-2 text-sm text-zinc-500">
        <span>{sendIssue.message}</span>
        {sendIssue.section !== "quote" && onOpenPrerequisites && <button type="button"
          onClick={() => { if (sendIssue.section !== "quote") onOpenPrerequisites(sendIssue.section); }}
          className="font-medium text-brand-600 hover:underline">Hoàn thiện thông tin</button>}
      </div>}

      {(serverLocked || isQuoteLocked(lead.status)) && <p role="status" className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600">{lockedQuoteMessage}</p>}
      {!canQuote && <p role="status" className="text-sm text-zinc-500">Bạn chỉ có quyền xem báo giá.</p>}

      <section className="space-y-4">
        <div className="overflow-x-auto rounded-lg border border-zinc-200">
          <table aria-label="Chi tiết dịch vụ báo giá" className="w-full min-w-[1040px] table-fixed text-sm">
            <colgroup><col /><col className="w-48" /><col className="w-20" /><col className="w-40" /><col className="w-36" /><col className="w-28" /><col className="w-10" /></colgroup>
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs font-medium text-zinc-500">
              <tr>
                <th scope="col" className="px-3 py-3">Dịch vụ</th>
                <th scope="col" className="px-3 py-3">Hình thức thu phí</th>
                <th scope="col" className="px-2 py-3 text-right">SL</th>
                <th scope="col" className="px-3 py-3 text-right">Đơn giá chưa thuế</th>
                <th scope="col" className="px-3 py-3 text-right">Thành tiền</th>
                <th scope="col" className="px-2 py-3 text-center">Chi tiết</th>
                <th scope="col"><span className="sr-only">Thao tác</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {items.map((item, idx) => item.status === "REMOVED" ? null : <Fragment key={idx}>
                <tr className="align-top">
                  <td className="p-3">
                    <div className="flex min-w-0 items-center">
                      <ServiceLineInput value={item.serviceName} catalog={catalog} disabled={editingDisabled}
                        focusRequested={focusLine === idx} rowNumber={idx + 1} className={lineInputCls}
                        onChange={(value) => handleUpdateItem(idx, "serviceName", value)}
                        onSelect={(service) => handleSelectCatalogService(idx, service.id)}
                        onUseText={() => onItemsChange(items.map((row, index) => index === idx
                          ? { ...row, serviceCatalogId: undefined, serviceName: row.serviceName.trim() } : row))} />
                    </div>
                  </td>
                  <td className="p-3">
                    <select value={item.billingType === "ONEOFF" ? "VU_VIEC" : item.billingType} disabled={editingDisabled}
                      aria-label={"Hình thức thu phí dòng " + (idx + 1)}
                      onChange={(event) => handleUpdateItem(idx, "billingType", event.target.value)} className={lineInputCls}>
                      <option value="KHOI_TAO">Phí khởi tạo (1 lần)</option>
                      <option value="DINH_KY_THANG">Định kỳ hàng tháng</option>
                      <option value="DINH_KY_QUY">Định kỳ hàng quý</option>
                      <option value="DINH_KY_NAM">Định kỳ hàng năm</option>
                      <option value="VU_VIEC">Vụ việc / Một lần</option>
                    </select>
                  </td>
                  <td className="p-3">
                    <input type="number" min={1} value={item.quantity} disabled={editingDisabled}
                      aria-label={"Số lượng dòng " + (idx + 1)}
                      onChange={(event) => handleUpdateItem(idx, "quantity", Math.max(1, parseInt(event.target.value) || 1))}
                      className={lineInputCls + " text-right tabular-nums"} />
                  </td>
                  <td className="p-3">
                    <label className="sr-only" htmlFor={"quote-price-" + idx}>Đơn giá dòng {idx + 1}</label>
                    <MoneyInput id={"quote-price-" + idx} value={String(item.unitPrice)} disabled={editingDisabled}
                      onChange={(value) => handleUpdateItem(idx, "unitPrice", Number(value || "0"))}
                      className={lineInputCls + " text-right tabular-nums"} />
                  </td>
                  <td className="px-3 py-5 text-right tabular-nums">{money(item.amount)}</td>
                  <td className="px-2 py-3 text-center">
                    <button type="button" onClick={() => toggleExpandRow(idx)} disabled={busy || disabled}
                      aria-expanded={!!expandedRows[idx]} aria-controls={expandedRows[idx] ? "quote-details-" + idx : undefined}
                      className="inline-flex min-h-9 items-center gap-1 rounded px-2 text-xs text-zinc-600 hover:bg-zinc-50 focus-visible:outline-brand-500 disabled:opacity-50">
                      {expandedRows[idx] ? "Thu gọn" : "Chi tiết"}
                      {expandedRows[idx] ? <ChevronUp className="h-3 w-3" aria-hidden="true" /> : <ChevronDown className="h-3 w-3" aria-hidden="true" />}
                    </button>
                  </td>
                  <td className="px-2 py-5 text-center">
                    {!locked && <button type="button" onClick={() => handleRemoveItem(idx)} disabled={busy || disabled}
                      title="Xóa dòng dịch vụ" aria-label={"Xóa dòng dịch vụ " + (idx + 1)}
                      className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600 focus-visible:outline-brand-500 disabled:opacity-50">
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>}
                  </td>
                </tr>
                {expandedRows[idx] && <tr id={"quote-details-" + idx} className="bg-zinc-50/50">
                  <td colSpan={7} className="p-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      {([
                        { key: "applicablePeriod", label: "Kỳ áp dụng", placeholder: "Ví dụ: Từ tháng 08/2026, cả năm 2026...", multiline: false },
                        { key: "documentVolume", label: "Số lượng chứng từ / Quy mô", placeholder: "Ví dụ: Dưới 50 hóa đơn/tháng, 1–10 lao động...", multiline: false },
                        { key: "scopeIncluded", label: "Phạm vi bao gồm", placeholder: "Nhập các công việc trong phạm vi dịch vụ...", multiline: true },
                        { key: "scopeExcluded", label: "Phạm vi loại trừ", placeholder: "Nhập các công việc ngoài phạm vi dịch vụ...", multiline: true },
                      ] as const).map((field) => <label key={field.key} className="block space-y-1.5">
                        <span className="text-xs font-medium text-zinc-500">{field.label}</span>
                        {field.multiline ? <textarea value={item[field.key] || ""} rows={3} disabled={editingDisabled}
                          onChange={(event) => handleUpdateItem(idx, field.key, event.target.value)}
                          placeholder={field.placeholder} className={detailInputCls} />
                          : <input value={item[field.key] || ""} disabled={editingDisabled}
                            onChange={(event) => handleUpdateItem(idx, field.key, event.target.value)}
                            placeholder={field.placeholder} className={detailInputCls} />}
                      </label>)}
                    </div>
                  </td>
                </tr>}
              </Fragment>)}
              {!locked && <tr><td colSpan={7} className="px-3 py-3">
                <button type="button" onClick={handleAddItem} disabled={busy || disabled}
                  className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-brand-600 hover:text-brand-700 focus-visible:outline-brand-500 disabled:opacity-50">
                  <Plus className="h-4 w-4" aria-hidden="true" /> Thêm một dòng
                </button>
              </td></tr>}
            </tbody>
          </table>
        </div>

        <div className="grid gap-6 border-t border-zinc-100 pt-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-zinc-600">Điều khoản thanh toán</span>
            <textarea value={paymentTerms} onChange={(event) => onPaymentTermsChange(event.target.value)} disabled={editingDisabled}
              placeholder="Nhập điều khoản thanh toán..." rows={3} className={detailInputCls} />
          </label>
          <div className="ml-auto w-full max-w-xs space-y-2 text-sm tabular-nums text-zinc-900">
            <div className="flex justify-between gap-4"><span>Tiền trước thuế</span><span>{money(subtotal)}</span></div>
            <div className="flex items-center justify-between gap-4">
              <label className="flex items-center gap-1">Chiết khấu (
                <input type="number" min={0} max={100} value={discountPercent} disabled={editingDisabled} aria-label="Chiết khấu phần trăm"
                  onChange={(event) => onDiscountChange(Math.max(0, Math.min(100, parseFloat(event.target.value) || 0)))}
                  className="w-12 rounded border border-transparent bg-transparent py-0.5 text-right text-sm hover:border-zinc-200 focus:border-brand-500 focus:outline-none" />%)
              </label>
              <span>-{money(discountAmount)}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <label className="flex items-center gap-1">VAT (
                <input type="number" min={0} max={30} value={vatPercent} disabled={editingDisabled} aria-label="VAT phần trăm"
                  onChange={(event) => onVatChange(Math.max(0, Math.min(100, parseFloat(event.target.value) || 0)))}
                  className="w-12 rounded border border-transparent bg-transparent py-0.5 text-right text-sm hover:border-zinc-200 focus:border-brand-500 focus:outline-none" />%)
              </label>
              <span>{money(vatAmount)}</span>
            </div>
            <div className="flex justify-between gap-4 border-t pt-2 font-bold"><span>Tổng thanh toán</span><span>{money(grandTotal)}</span></div>
          </div>
        </div>
      </section>
      <Dialog.Root open={cancelIndex !== null} onOpenChange={(open) => { if (!open) setCancelIndex(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-[61] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white p-6 shadow-xl">
            <Dialog.Title className="font-semibold">Loại bỏ dịch vụ khỏi báo giá</Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-zinc-600">Nhập lý do để lưu lịch sử thay đổi khi lưu báo giá.</Dialog.Description>
            <label className="mt-4 block space-y-2 text-sm">
              <span>Lý do loại bỏ</span>
              <textarea value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} className={detailInputCls} rows={3} />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Dialog.Close type="button" className="rounded border px-3 py-2 text-sm">Hủy</Dialog.Close>
              <button type="button" disabled={!cancelReason.trim() || editingDisabled} className="rounded bg-red-600 px-3 py-2 text-sm text-white disabled:opacity-50"
                onClick={() => {
                  onItemsChange(items.map((item, index) => index === cancelIndex
                    ? { ...item, status: "REMOVED", cancelReason: cancelReason.trim() } : item));
                  setCancelIndex(null);
                }}>Loại bỏ</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
