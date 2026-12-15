"use client";

import Link from "next/link";
import { TablePagination } from "@/components/ui/table-pagination";
import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useState } from "react";
import { useDashboardQuery, useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { Search, Filter, Plus, X, Loader2, AlertTriangle, Sparkles } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/format";
import { MonthField, formatMonthPeriod } from "@/components/ui/date-field";
import {
  getInvoicesAction,
  generateInvoicesAction,
} from "@/modules/finance/actions";
import { InvoiceStatus, CustomerType } from "@prisma/client";
import { toast } from "sonner";
import { StatusBadge } from "@/components/common/StatusBadge";
import { erpButtonClass } from "@/components/ui/erp-button";
import { InvoiceReminderModal } from "./InvoiceReminderModal";
import { APP_UI } from "@/lib/app-ui";
import { invoicePaymentStatus, isInvoiceOverdue, type InvoicePaymentStatus } from "@/modules/finance/invoice-status";

export interface CustomerListItem {
  id: string;
  name: string;
  taxCode: string | null;
}

export interface SerializedInvoice {
  id: string;
  customerId: string;
  contractId: string | null;
  number: string | null;
  amount: number;
  paidAmount: number;
  issueDate: Date | null;
  dueDate: Date | null;
  paidDate: Date | null;
  status: InvoiceStatus;
  paymentStatus?: InvoicePaymentStatus | null;
  isOverdue?: boolean;
  period: string | null;
  vatPercent: number | null;
  note: string | null;
  isOpening: boolean;
  referenceCode: string | null;
  customerType: string | null;
  vatDemo?: { id: string; number: string } | null;
  customer: {
    id: string;
    name: string;
    taxCode: string | null;
    prepaidBalance: number;
  };
  contract: {
    id: string;
    contractCode: string | null;
  } | null;
}

export interface UnpaidInvoiceItem {
  id: string;
  number: string | null;
  amount: number;
  paidAmount: number;
  period: string | null;
  remaining: number;
}

type InvoiceGenerationDetail = {
  contractId: string;
  contractCode: string;
  customerName: string;
  reason?: string;
  invoiceId?: string;
};

type InvoiceGenerationSummary = {
  count: number;
  scannedCount: number;
  skippedCount: number;
  failedCount: number;
  created: InvoiceGenerationDetail[];
  skipped: InvoiceGenerationDetail[];
  failed: InvoiceGenerationDetail[];
};

function currentBusinessPeriod(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return `${year}-${month}`;
}

const STATUS_BADGES = {
  DRAFT: { label: "Nháp", className: "border-zinc-600 bg-zinc-600 text-white dark:border-zinc-500 dark:bg-zinc-500" },
  UNPAID: { label: "Chưa thanh toán", className: "border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500" },
  PARTIAL: { label: "Thanh toán một phần", className: "border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-500" },
  PAID: { label: "Đã thanh toán", className: "border-[var(--status-paid)] bg-[var(--status-paid)] text-white" },
  OVERDUE: { label: "Quá hạn", className: "border-[var(--status-overdue)] bg-[var(--status-overdue)] text-white" },
};

const CONFIRMED_BADGE = { label: "Đã vào sổ", className: "border-brand-600 bg-brand-600 text-white dark:border-brand-500 dark:bg-brand-500" };
const CUSTOMER_TYPE_PRESENTATION: Record<string, { label: string; className: string }> = {
  DOANH_NGHIEP: { label: "Doanh nghiệp", className: "text-[var(--customer-type-enterprise)] dark:text-blue-400" },
  HO_KINH_DOANH: { label: "Hộ kinh doanh", className: "text-black dark:text-zinc-100" },
};
const UNCLASSIFIED_CUSTOMER = { label: "Cần rà soát phân loại", className: "text-zinc-800 dark:text-zinc-200" };
const FINANCE_BADGE_CLASS = "min-w-max whitespace-nowrap";

export function InvoiceTab({ period: periodFilter }: { period: string }) {
  const router = useRouter();
  const cache = useDashboardQueryCache();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [paymentFilter, setPaymentFilter] = useState<string>("ALL");
  const [dueFilter, setDueFilter] = useState<string>("ALL");
  const [customerTypeFilter, setCustomerTypeFilter] = useState<string>("ALL");

  // Modals visibility state
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);

  // Selected invoice for AI reminder
  const [selectedInvoiceForReminder, setSelectedInvoiceForReminder] = useState<SerializedInvoice | null>(null);

  const loadInvoices = useCallback(async () => {
    const res = await getInvoicesAction({
      search: search || undefined,
      status: statusFilter === "ALL" ? undefined : (statusFilter as InvoiceStatus),
      paymentStatus: paymentFilter === "ALL" ? undefined : paymentFilter as InvoicePaymentStatus,
      overdue: dueFilter === "ALL" ? undefined : dueFilter === "OVERDUE",
      period: periodFilter || undefined,
      customerType: customerTypeFilter === "ALL" ? undefined : (customerTypeFilter as CustomerType | "REVIEW"),
      page,
      limit: pageSize,
    });
    if (!res.success || !res.data) throw new Error(res.error || "Không thể tải danh sách hóa đơn");
    return res.data;
  }, [search, statusFilter, paymentFilter, dueFilter, periodFilter, customerTypeFilter, page, pageSize]);
  const { data, loading, refreshing, error, reload } = useDashboardQuery(
    "finance", JSON.stringify(["invoices", search, statusFilter, paymentFilter, dueFilter, periodFilter, customerTypeFilter, page, pageSize]), loadInvoices,
  );
  const invoices = (data?.items ?? []) as unknown as SerializedInvoice[];
  const total = data?.pagination.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (data && page > lastPage) startTransition(() => setPage(lastPage));
  }, [data, page, lastPage]);

  const handleSearchKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      if (page !== 1) setPage(1);
      else void reload();
    }
  };

  return (
    <div className="space-y-6">
      {/* Search and Filters Header */}
      <div className="flex flex-col gap-4 rounded-lg border border-zinc-200 bg-white p-4 md:flex-row md:items-center md:justify-between md:p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px]">
            <Search className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              onKeyDown={handleSearchKeyPress}
              placeholder="Mã hóa đơn, tên công ty, MST... (Enter)"
              className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-zinc-400 shrink-0" />
            <select
              aria-label="Trạng thái chứng từ"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
            >
              <option value="ALL">Tất cả chứng từ</option>
              <option value="DRAFT">Nháp</option>
              <option value="POSTED">Đã vào sổ</option>
            </select>
          </div>

          <select aria-label="Tình hình thanh toán" value={paymentFilter} onChange={(event) => { setPaymentFilter(event.target.value); setPage(1); }} className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-zinc-700 dark:bg-zinc-900">
            <option value="ALL">Tất cả thanh toán</option>
            <option value="UNPAID">Chưa thanh toán</option>
            <option value="PARTIAL">Thanh toán một phần</option>
            <option value="PAID">Đã thanh toán</option>
          </select>
          <select aria-label="Hạn thanh toán" value={dueFilter} onChange={(event) => { setDueFilter(event.target.value); setPage(1); }} className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-zinc-700 dark:bg-zinc-900">
            <option value="ALL">Tất cả hạn trả</option>
            <option value="OVERDUE">Quá hạn</option>
            <option value="NOT_OVERDUE">Không quá hạn</option>
          </select>

          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-zinc-400 shrink-0" />
            <select
              value={customerTypeFilter}
              onChange={(e) => {
                setCustomerTypeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
            >
              <option value="ALL">Tất cả loại KH</option>
              <option value="DOANH_NGHIEP">Doanh nghiệp</option>
              <option value="HO_KINH_DOANH">Hộ kinh doanh</option>
              <option value="REVIEW">Cần rà soát</option>
            </select>
          </div>

        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowGenerateModal(true)}
            className={erpButtonClass("secondary", "md")}
          >
            <span>Tạo nháp theo hợp đồng</span>
          </button>
          <Link href={`${APP_UI.invoiceCreate.href}?period=${encodeURIComponent(periodFilter)}`} className={erpButtonClass("primary", "md")}>
            <Plus className="h-4 w-4" />
            <span>{APP_UI.invoiceCreate.label}</span>
          </Link>
        </div>
      </div>

      {/* Invoices List Table */}
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-zinc-200 dark:divide-zinc-800 text-left text-sm">
            <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 text-[11px] font-bold uppercase tracking-wider">
              <tr>
                <th className="px-6 py-3.5">Hóa đơn / Chứng từ</th>
                <th className="px-6 py-3.5">Khách hàng</th>
                <th className="px-6 py-3.5">Ngày chứng từ</th>
                <th className="px-6 py-3.5">Hạn thanh toán</th>
                <th className="px-6 py-3.5">Kỳ phí</th>
                <th className="px-6 py-3.5 text-right">Tổng cộng</th>
                <th className="px-6 py-3.5 text-right">Đã thanh toán</th>
                <th className="px-6 py-3.5">Thanh toán</th>
                <th className="px-6 py-3.5" title="Trạng thái chứng từ công nợ, độc lập với phát hành MISA">Trạng thái</th>
                <th className="px-6 py-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-zinc-700 dark:text-zinc-300">
              {refreshing && <tr><td colSpan={10} className="p-2 text-xs text-zinc-500" role="status">Đang cập nhật hóa đơn…</td></tr>}
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-zinc-400">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2 text-brand-500" />
                    Đang tải dữ liệu hóa đơn...
                  </td>
                </tr>
              ) : error ? (
                <tr><td colSpan={10} className="py-10 text-center text-sm text-red-700" role="alert">
                  {error} <button type="button" onClick={reload} className="ml-2 font-semibold underline">Thử lại</button>
                </td></tr>
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-zinc-400">
                    Không tìm thấy hóa đơn nào phù hợp.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const remaining = inv.amount - inv.paidAmount;
                  const isDraft = inv.status === "DRAFT";
                  const payment = inv.paymentStatus ?? invoicePaymentStatus(inv);
                  const paymentStatus = payment ? STATUS_BADGES[payment] : null;
                  const documentStatus = inv.isOpening ? null : isDraft ? STATUS_BADGES.DRAFT : CONFIRMED_BADGE;
                  const overdue = inv.isOverdue ?? isInvoiceOverdue(inv);
                  const customerType = CUSTOMER_TYPE_PRESENTATION[inv.customerType ?? ""] ?? UNCLASSIFIED_CUSTOMER;
                  return (
                    <tr key={inv.id} tabIndex={inv.isOpening ? undefined : 0} aria-label={inv.isOpening ? undefined : `Mở ${inv.status === "DRAFT" ? "hóa đơn nháp" : inv.number}`} onClick={(event) => {
                      if (inv.isOpening || (event.target as HTMLElement).closest("a,button,input,select,textarea")) return;
                      if (window.getSelection()?.toString()) return;
                      router.push(`/finance/invoices/${encodeURIComponent(inv.id)}`);
                    }} onKeyDown={(event) => {
                      if (!inv.isOpening && event.target === event.currentTarget && ["Enter", " "].includes(event.key)) { event.preventDefault(); router.push(`/finance/invoices/${encodeURIComponent(inv.id)}`); }
                    }} className={`hover:bg-zinc-50/50 dark:hover:bg-zinc-900/50 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 ${inv.isOpening ? "" : "cursor-pointer"}`}>
                      <td className="px-6 py-4 font-medium text-zinc-950 dark:text-zinc-50">
                        <div>{inv.status === "DRAFT" ? "Hóa đơn nháp" : inv.number}</div>
                        {inv.referenceCode && <div className="text-[10px] text-zinc-400">MISA: {inv.referenceCode}</div>}
                      </td>
                      <td className="px-6 py-4">
                        <Link
                          href={`/customers/${encodeURIComponent(inv.customerId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`${customerType.label} · Mở hồ sơ khách hàng trong tab mới`}
                          aria-label={`${inv.customer?.name ?? "Khách hàng"} · ${customerType.label}`}
                          className={`font-semibold underline decoration-current underline-offset-2 hover:decoration-2 focus-visible:outline-brand-500 ${customerType.className}`}
                        >
                          {inv.customer?.name}
                        </Link>
                        <div className="text-xs text-zinc-500">MST: {inv.customer?.taxCode}</div>
                      </td>
                      <td className="px-6 py-4">{inv.issueDate ? formatDate(inv.issueDate) : "Chưa chọn"}</td>
                      <td className={`px-6 py-4 ${overdue ? "font-medium text-[var(--status-overdue)]" : ""}`} title={overdue ? "Quá hạn thanh toán" : undefined} aria-label={overdue ? `${formatDate(inv.dueDate)} · Quá hạn thanh toán` : undefined}>
                        {formatDate(inv.dueDate)}
                        {overdue && <div className="text-xs">Quá hạn</div>}
                      </td>
                      <td className="px-6 py-4">{formatMonthPeriod(inv.period) || "—"}</td>
                      <td className="px-6 py-4 text-right font-bold text-zinc-950 dark:text-zinc-50">
                        {formatCurrency(inv.amount)}
                      </td>
                      <td className="px-6 py-4 text-right text-brand-600 dark:text-brand-400 font-semibold">
                        {formatCurrency(inv.paidAmount)}
                      </td>
                      <td className="px-6 py-4">
                        {paymentStatus ? <StatusBadge colorClass={paymentStatus.className} label={paymentStatus.label} className={FINANCE_BADGE_CLASS} /> : <span className="text-zinc-400" aria-label="Chưa xác nhận công nợ">—</span>}
                      </td>
                      <td className="px-6 py-4">
                        {documentStatus ? <StatusBadge colorClass={documentStatus.className} label={documentStatus.label} className={FINANCE_BADGE_CLASS} /> : <span className="text-zinc-400" aria-label="Số dư đầu kỳ không phải hóa đơn">—</span>}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {inv.status === "DRAFT" ? (
                          <Link href={`/finance/invoices/${encodeURIComponent(inv.id)}`} className={erpButtonClass("secondary", "sm", "min-w-max whitespace-nowrap")}>Kiểm tra / Xác nhận</Link>
                        ) : remaining > 0 ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              title="AI soạn thảo thông báo đối soát và nhắc nợ gửi khách hàng"
                              onClick={() => {
                                setSelectedInvoiceForReminder(inv);
                                setShowReminderModal(true);
                              }}
                              className={erpButtonClass(
                                "soft",
                                "sm",
                                overdue
                                  ? "min-w-max whitespace-nowrap border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
                                  : "min-w-max whitespace-nowrap border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                              )}
                            >
                              <Sparkles className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                              Nhắc phí
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination page={page} total={total} pageSize={pageSize} disabled={loading}
          onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
      </div>

      {/* MODAL: GENERATE INVOICES */}
      <GenerateInvoicesModal
        isOpen={showGenerateModal}
        onClose={() => setShowGenerateModal(false)}
        onSuccess={() => {
          setPage(1);
          cache?.invalidate("finance", "calendar");
        }}
      />

      {/* MODAL: AI INVOICE REMINDER DRAFT */}
      <InvoiceReminderModal
        isOpen={showReminderModal}
        onClose={() => {
          setShowReminderModal(false);
          setSelectedInvoiceForReminder(null);
        }}
        invoice={selectedInvoiceForReminder}
      />
    </div>
  );
}

// ─── Modal components inside the file to keep modularity ───



function GenerateInvoicesModal({
  isOpen,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<InvoiceGenerationSummary | null>(null);

  if (!isOpen) return null;

  const handleClose = () => {
    setResult(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsSubmitting(true);
    const formData = new FormData(e.currentTarget);
    const period = formData.get("period") as string;

    try {
      const res = await generateInvoicesAction(period);
      if (res.success) {
        setResult(res.data);
        if (res.data.failedCount > 0) toast.warning(res.message);
        else toast.success(res.message);
        onSuccess();
      } else {
        toast.error(res.error || "Không thể tạo nháp theo hợp đồng");
      }
    } catch {
      toast.error("Không thể kết nối đến máy chủ");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-lg rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between border-b pb-4 mb-4 dark:border-zinc-800">
          <h2 className="font-bold text-base text-zinc-900 dark:text-zinc-50">Tạo nháp theo hợp đồng</h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Đóng"
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {result ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Đã quét", result.scannedCount],
                ["Đã tạo", result.count],
                ["Bỏ qua", result.skippedCount],
                ["Lỗi", result.failedCount],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</div>
                  <div className="mt-1 text-xl font-bold text-zinc-900 dark:text-zinc-50">{value}</div>
                </div>
              ))}
            </div>

            {result.created.length > 0 && <div className="max-h-48 space-y-2 overflow-y-auto text-sm">
              {result.created.map((item) => item.invoiceId && <Link key={item.contractId} href={`/finance/invoices/${encodeURIComponent(item.invoiceId)}`} className="block text-brand-700 hover:underline dark:text-brand-400">{item.contractCode} · {item.customerName} — Kiểm tra nháp</Link>)}
            </div>}

            {(result.skipped.length > 0 || result.failed.length > 0) && (
              <div className="max-h-64 space-y-3 overflow-y-auto rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                {result.failed.length > 0 && (
                  <div>
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                      <AlertTriangle className="h-4 w-4" /> Lỗi cần kiểm tra
                    </div>
                    <div className="space-y-2">
                      {result.failed.map((item) => (
                        <div key={item.contractId} className="text-xs text-zinc-600 dark:text-zinc-300">
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{item.contractCode}</span>
                          {` · ${item.customerName}: ${item.reason}`}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {result.skipped.length > 0 && (
                  <div>
                    <div className="mb-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">Hợp đồng được bỏ qua</div>
                    <div className="space-y-2">
                      {result.skipped.map((item) => (
                        <div key={item.contractId} className="text-xs text-zinc-500 dark:text-zinc-400">
                          <span className="font-semibold text-zinc-700 dark:text-zinc-200">{item.contractCode}</span>
                          {` · ${item.customerName}: ${item.reason}`}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <button type="button" onClick={handleClose} className={erpButtonClass("primary", "md")}>
                Đóng
              </button>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
              Chọn kỳ tính phí (YYYY-MM) <span className="text-red-500">*</span>
            </label>
            <MonthField
              name="period"
              required
              defaultValue={currentBusinessPeriod()}
              className="w-full"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              Tạo nháp cho hợp đồng đến kỳ và đã cấu hình phí mỗi kỳ chưa VAT. Chu kỳ được tính từ tháng bắt đầu dịch vụ. Ngày chứng từ và hạn thanh toán để kế toán chọn; chưa vào sổ, chưa phát hành MISA. Ngày lập hóa đơn được chọn riêng khi gửi MISA.
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t dark:border-zinc-800">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg border px-4 py-2 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-xs px-4 py-2 disabled:opacity-50"
            >
              {isSubmitting ? (
                <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Đang tạo nháp...</span>
              ) : "Tạo nháp"}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
