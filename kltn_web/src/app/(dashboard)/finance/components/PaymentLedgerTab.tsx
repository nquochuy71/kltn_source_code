"use client";

import Link from "next/link";
import { TablePagination } from "@/components/ui/table-pagination";
import { startTransition, useCallback, useEffect, useState } from "react";
import { useDashboardQuery, useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { Search, Filter, RotateCcw, AlertTriangle, X, Loader2 } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/format";
import { getPaymentsAction, reversePaymentAction } from "@/modules/finance/actions";
import { PaymentChannel, PaymentLedgerKind, CustomerType } from "@prisma/client";
import { toast } from "sonner";
import { StatusBadge } from "@/components/common/StatusBadge";
import { UserProfilePopover, AssigneeInfo } from "@/components/ui/UserProfilePopover";

export interface SerializedPaymentLedger {
  id: string;
  invoiceId: string | null;
  customerId: string;
  paidDate: Date;
  amount: number;
  period: string;
  kind: PaymentLedgerKind;
  paymentChannel?: PaymentChannel | null;
  note: string | null;
  recordedById: string | null;
  reversedById: string | null;
  reversalReason: string | null;
  customerType: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  customer: {
    id: string;
    name: string;
    taxCode: string | null;
  };
  invoice: {
    id: string;
    number: string | null;
  } | null;
  recordedBy: AssigneeInfo | null;
}

const KIND_BADGES: Record<PaymentLedgerKind, { label: string; className: string }> = {
  PAYMENT: { label: "Thanh toán", className: "border-[var(--customer-type-enterprise)] bg-[var(--customer-type-enterprise)] text-white" },
  PREPAID: { label: "Trả trước / Cọc", className: "border-purple-600 bg-purple-600 text-white dark:border-purple-500 dark:bg-purple-500" },
  REVERSAL: { label: "Bút toán đảo", className: "border-[var(--status-overdue)] bg-[var(--status-overdue)] text-white" },
};

const LEDGER_STATUS_BADGES = {
  POSTED: { label: "Đã vào sổ", className: "border-brand-600 bg-brand-600 text-white dark:border-brand-500 dark:bg-brand-500" },
  REVERSED: { label: "Đã đảo", className: "border-[var(--status-overdue)] bg-[var(--status-overdue)] text-white" },
};
const CUSTOMER_TYPE_PRESENTATION: Record<string, { label: string; className: string }> = {
  DOANH_NGHIEP: { label: "Doanh nghiệp", className: "text-[var(--customer-type-enterprise)] dark:text-blue-400" },
  HO_KINH_DOANH: { label: "Hộ kinh doanh", className: "text-black dark:text-zinc-100" },
};
const UNCLASSIFIED_CUSTOMER = { label: "Cần rà soát phân loại", className: "text-zinc-800 dark:text-zinc-200" };
const LEDGER_BADGE_CLASS = "min-w-max whitespace-nowrap";

export function PaymentLedgerTab({ period: periodFilter }: { period: string }) {
  const cache = useDashboardQueryCache();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("ALL");
  const [customerTypeFilter, setCustomerTypeFilter] = useState<string>("ALL");

  // Reversal Modal state
  const [reversingPayment, setReversingPayment] = useState<SerializedPaymentLedger | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const [isReversing, setIsReversing] = useState(false);

  const loadPayments = useCallback(async () => {
    const res = await getPaymentsAction({
      search: appliedSearch || undefined,
      paidMonth: periodFilter,
      kind: kindFilter === "ALL" ? undefined : (kindFilter as PaymentLedgerKind),
      customerType: customerTypeFilter === "ALL" ? undefined : (customerTypeFilter as CustomerType | "REVIEW"),
      page,
      limit: pageSize,
    });
    if (!res.success || !res.data) throw new Error(res.error || "Không thể tải nhật ký thu tiền");
    return res.data;
  }, [appliedSearch, periodFilter, kindFilter, customerTypeFilter, page, pageSize]);
  const { data, loading, refreshing, error, reload } = useDashboardQuery(
    "finance", JSON.stringify(["payments", appliedSearch, periodFilter, kindFilter, customerTypeFilter, page, pageSize]), loadPayments,
  );
  const payments = (data?.items ?? []) as unknown as SerializedPaymentLedger[];
  const total = data?.pagination.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (data && page > lastPage) startTransition(() => setPage(lastPage));
  }, [data, page, lastPage]);

  const handleReverseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingPayment) return;
    if (reversalReason.trim().length < 5) {
      toast.error("Vui lòng nhập lý do hoàn tác tối thiểu 5 ký tự");
      return;
    }

    setIsReversing(true);
    try {
      const res = await reversePaymentAction(reversingPayment.id, reversalReason);
      if (res.success) {
        toast.success(res.message);
        setReversingPayment(null);
        setReversalReason("");
        cache?.invalidate("finance", "calendar");
      } else {
        toast.error(res.error || "Lỗi khi đảo bút toán");
      }
    } catch {
      toast.error("Không thể kết nối đến máy chủ");
    } finally {
      setIsReversing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filters Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center justify-between rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 md:p-5 ">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                const value = event.target.value;
                setSearch(value);
                if (!value) {
                  setAppliedSearch("");
                  setPage(1);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  setAppliedSearch(search.trim());
                  setPage(1);
                }
              }}
              placeholder="Mã GD, khách hàng, hóa đơn... (Enter)"
              className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-zinc-400 shrink-0" />
            <select
              value={kindFilter}
              onChange={(e) => {
                setKindFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
            >
              <option value="ALL">Tất cả loại giao dịch</option>
              {Object.entries(KIND_BADGES).map(([val, { label }]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-zinc-400 shrink-0" />
            <select
              value={customerTypeFilter}
              onChange={(e) => {
                setCustomerTypeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
            >
              <option value="ALL">Tất cả loại KH</option>
              <option value="DOANH_NGHIEP">Doanh nghiệp</option>
              <option value="HO_KINH_DOANH">Hộ kinh doanh</option>
              <option value="REVIEW">Cần rà soát</option>
            </select>
          </div>

        </div>
      </div>

      {/* Ledger Table */}
      <div className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 ">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-zinc-200 dark:divide-zinc-800 text-left text-sm">
            <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 text-[11px] font-bold uppercase tracking-wider">
              <tr>
                <th className="px-6 py-3.5">Mã GD</th>
                <th className="px-6 py-3.5">Ngày thu</th>
                <th className="px-6 py-3.5">Khách hàng</th>
                <th className="px-6 py-3.5">Loại GD</th>
                <th className="px-6 py-3.5">Phương thức</th>
                <th className="px-6 py-3.5">Liên kết HĐ</th>
                <th className="px-6 py-3.5 text-right">Số tiền</th>
                <th className="px-6 py-3.5">Ghi nhận bởi</th>
                <th className="px-6 py-3.5">Trạng thái</th>
                <th className="px-6 py-3.5">Ghi chú</th>
                <th className="px-6 py-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-zinc-700 dark:text-zinc-300">
              {refreshing && <tr><td colSpan={11} className="p-2 text-xs text-zinc-500" role="status">Đang cập nhật nhật ký thu tiền…</td></tr>}
              {loading ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-zinc-400">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2 text-brand-500" />
                    Đang tải nhật ký thu tiền...
                  </td>
                </tr>
              ) : error ? (
                <tr><td colSpan={11} className="py-10 text-center text-sm text-red-700" role="alert">
                  {error} <button type="button" onClick={reload} className="ml-2 font-semibold underline">Thử lại</button>
                </td></tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-zinc-400">
                    Không tìm thấy giao dịch nào.
                  </td>
                </tr>
              ) : (
                payments.map((pay) => {
                  const badge = KIND_BADGES[pay.kind as PaymentLedgerKind] || { label: pay.kind, className: "" };
                  const isReversal = pay.kind === PaymentLedgerKind.REVERSAL;
                  // The existing field also points back to the original on a reversal row.
                  // That negative entry is posted, not itself reversed.
                  const isReversed = !isReversal && Boolean(pay.reversedById);
                  const status = isReversed ? LEDGER_STATUS_BADGES.REVERSED : LEDGER_STATUS_BADGES.POSTED;
                  const customerType = CUSTOMER_TYPE_PRESENTATION[pay.customerType ?? ""] ?? UNCLASSIFIED_CUSTOMER;
                  
                  return (
                    <tr key={pay.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-900/50 transition-colors">
                      <td className="px-6 py-4 font-mono text-xs text-zinc-500">{pay.id.slice(-8)}</td>
                      <td className="px-6 py-4">{formatDate(pay.paidDate)}</td>
                      <td className="px-6 py-4">
                        <Link
                          href={`/customers/${encodeURIComponent(pay.customerId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`${customerType.label} · Mở hồ sơ khách hàng trong tab mới`}
                          aria-label={`${pay.customer?.name ?? "Khách hàng"} · ${customerType.label}`}
                          className={`font-semibold underline decoration-current underline-offset-2 hover:decoration-2 focus-visible:outline-brand-500 ${customerType.className}`}
                        >
                          {pay.customer?.name}
                        </Link>
                        <div className="text-xs text-zinc-500">MST: {pay.customer?.taxCode}</div>
                      </td>
                      <td className="px-6 py-4">
                        <StatusBadge colorClass={badge.className} label={badge.label} className={LEDGER_BADGE_CLASS} />
                      </td>
                      <td className="px-6 py-4 text-xs">{pay.paymentChannel === PaymentChannel.CASH ? "Tiền mặt" : pay.paymentChannel === PaymentChannel.BANK_TRANSFER ? "Chuyển khoản" : "Chưa xác định"}</td>
                      <td className="px-6 py-4 text-zinc-500">
                        {pay.invoice ? pay.invoice.number : "—"}
                      </td>
                      <td className={`px-6 py-4 text-right font-bold ${isReversal ? "text-red-500" : "text-zinc-950 dark:text-zinc-50"}`}>
                        {isReversal ? "-" : ""}{formatCurrency(Math.abs(pay.amount))}
                      </td>
                      <td className="px-6 py-4 text-xs">
                        {pay.recordedBy ? (
                          <UserProfilePopover
                            assignee={pay.recordedBy}
                            trigger={
                              <span className="font-medium text-zinc-800 dark:text-zinc-200 hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer">
                                {pay.recordedBy.name}
                              </span>
                            }
                          />
                        ) : (
                          <span className="text-zinc-400">Hệ thống</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <StatusBadge colorClass={status.className} label={status.label} className={LEDGER_BADGE_CLASS} />
                      </td>
                      <td className="px-6 py-4">
                        <div className="max-w-[200px] truncate text-xs text-zinc-500 dark:text-zinc-400" title={pay.note || undefined}>{pay.note || "—"}</div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        {!isReversed && !isReversal && (
                          <button
                            type="button"
                            onClick={() => setReversingPayment(pay)}
                            className="inline-flex min-w-max items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--status-overdue)] bg-[var(--status-overdue)] px-2 py-1 text-xs font-semibold text-white transition-all hover:brightness-95"
                            title="Hoàn tác đảo bút toán"
                          >
                            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                            Đảo GD
                          </button>
                        )}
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

      {/* CONFIRM REVERSAL MODAL */}
      {reversingPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="relative w-full max-w-lg rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b pb-4 mb-4 dark:border-zinc-800">
              <h2 className="font-bold text-base text-zinc-900 dark:text-zinc-50 flex items-center gap-2 text-red-500">
                <AlertTriangle className="h-5 w-5" />
                Xác nhận đảo giao dịch
              </h2>
              <button onClick={() => setReversingPayment(null)} className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleReverseSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[0.8fr_1.2fr]">
                <div>
                  <div className="mb-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100">Mã giao dịch</div>
                  <div className="flex min-h-10 items-center rounded-lg border border-zinc-300 bg-transparent px-3 py-2 font-mono text-sm font-semibold text-zinc-900 dark:border-zinc-700 dark:text-zinc-100">
                    {reversingPayment.id.slice(-8)}
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100">Số tiền</div>
                  <div className="flex min-h-10 items-center rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm font-bold text-zinc-900 dark:border-zinc-700 dark:text-zinc-100">
                    {formatCurrency(reversingPayment.amount)}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="mb-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100">Tên khách hàng</div>
                  <div className="flex min-h-10 items-center rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm font-semibold leading-snug text-zinc-900 dark:border-zinc-700 dark:text-zinc-100">
                    {reversingPayment.customer?.name || "—"}
                  </div>
                </div>
              </div>
              <div className="text-xs font-medium leading-relaxed text-red-600 dark:text-red-400">
                Hành động này sẽ tạo một bút toán đối ứng âm để triệt tiêu số tiền đã thu, đồng thời mở lại công nợ hóa đơn liên quan. Không thể hoàn tác việc đảo này.
              </div>

              <div>
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  Lý do hoàn tác <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder="Nhập lý do chi tiết (Ví dụ: Nhập sai số tiền thu, khách yêu cầu hủy...)"
                  rows={3}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500/30 resize-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setReversingPayment(null)}
                  className="rounded-lg border px-4 py-2 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isReversing}
                  className="rounded-lg bg-red-500 hover:bg-red-600 text-white font-semibold text-xs px-4 py-2 disabled:opacity-50 flex items-center gap-2"
                >
                  {isReversing && <Loader2 className="h-3 w-3 animate-spin" />}
                  Đồng ý hoàn tác
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
