"use client";

import { useCallback } from "react";
import { AlertCircle, DollarSign, FileText, WalletCards } from "lucide-react";
import { useDashboardQuery } from "@/components/shell/DashboardQuerySession";
import { formatCurrency } from "@/lib/format";
import { getFinanceMonthSummaryAction } from "@/modules/finance/actions";

export function FinanceSummary({ period }: { period: string }) {
  const load = useCallback(async () => {
    const result = await getFinanceMonthSummaryAction(period);
    if (!result.success) throw new Error(result.error);
    return result.data;
  }, [period]);
  const { data: summary, loading, error, refreshing, reload } = useDashboardQuery("finance", "summary:" + period, load);
  if (loading) {
    return <div role="status" className="rounded-lg border border-zinc-200 bg-white p-5 text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">Đang tải tổng quan Tài chính…</div>;
  }
  if (!summary) {
    return <div role="alert" className="rounded-lg border border-zinc-200 bg-white p-5 text-sm text-red-700 dark:border-zinc-800 dark:bg-zinc-950">
      {error} <button type="button" onClick={reload} className="ml-2 font-semibold underline">Thử lại</button>
    </div>;
  }

  const periodLabel = `${period.slice(5)}/${period.slice(0, 4)}`;
  const { total: totalReceivables, enterprise: totalReceivablesDN, household: totalReceivablesHKD, review: totalReceivablesReview } = summary.receivables;
  const { total: totalOverdue, enterprise: totalOverdueDN, household: totalOverdueHKD, review: totalOverdueReview } = summary.overdue;
  const { total: totalMonthlyIncome, enterprise: totalMonthlyIncomeDN, household: totalMonthlyIncomeHKD, review: totalMonthlyIncomeReview } = summary.income;
  const { total: totalPrepaid, enterprise: totalPrepaidDN, household: totalPrepaidHKD, review: totalPrepaidReview } = summary.prepaid;
  const formatPrepaid = (value: bigint | null) => value === null ? "Chưa đủ lịch sử" : formatCurrency(value);

  return <div className="space-y-2">
    {refreshing && <p role="status" className="text-xs text-zinc-500">Đang cập nhật tổng quan…</p>}
    {/* Financial Metrics Cards */}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {/* Total Receivables Card */}
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 flex flex-col justify-between gap-3">
        <div className="flex items-center gap-4">
          <FileText className="h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400" />
          <div>
            <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider block">
              Công nợ kỳ {periodLabel}
            </span>
            <span className="text-lg font-bold text-zinc-900 dark:text-zinc-50" title="Số còn phải thu hiện tại của hóa đơn thuộc kỳ đã chọn">
              {formatCurrency(totalReceivables)}
            </span>
          </div>
        </div>
        <div className="border-t border-zinc-100 dark:border-zinc-800 pt-2 text-[10px] space-y-0.5 text-zinc-500">
          <div className="flex justify-between text-[var(--customer-type-enterprise)]">
            <span>Doanh nghiệp:</span>
            <span className="font-semibold">{formatCurrency(totalReceivablesDN)}</span>
          </div>
          <div className="flex justify-between text-black dark:text-zinc-100">
            <span>Hộ kinh doanh:</span>
            <span className="font-semibold">{formatCurrency(totalReceivablesHKD)}</span>
          </div>
          {totalReceivablesReview > 0n && (
            <div className="flex justify-between text-red-500 font-medium">
              <span>Cần rà soát:</span>
              <span>{formatCurrency(totalReceivablesReview)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Real Income Card */}
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 flex flex-col justify-between gap-3">
        <div className="flex items-center gap-4">
          <DollarSign className="h-5 w-5 shrink-0 text-brand-500" />
          <div>
            <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider block">
              Thực thu {periodLabel}
            </span>
            <span className="text-lg font-bold text-brand-500 dark:text-brand-400">
              {formatCurrency(totalMonthlyIncome)}
            </span>
          </div>
        </div>
        <div className="border-t border-zinc-100 dark:border-zinc-800 pt-2 text-[10px] space-y-0.5 text-zinc-500">
          <div className="flex justify-between text-[var(--customer-type-enterprise)]">
            <span>Doanh nghiệp:</span>
            <span className="font-semibold">{formatCurrency(totalMonthlyIncomeDN)}</span>
          </div>
          <div className="flex justify-between text-black dark:text-zinc-100">
            <span>Hộ kinh doanh:</span>
            <span className="font-semibold">{formatCurrency(totalMonthlyIncomeHKD)}</span>
          </div>
          {totalMonthlyIncomeReview > 0n && (
            <div className="flex justify-between text-red-500 font-medium">
              <span>Cần rà soát:</span>
              <span>{formatCurrency(totalMonthlyIncomeReview)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Overdue Debt Card */}
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 flex flex-col justify-between gap-3">
        <div className="flex items-center gap-4">
          <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
          <div>
            <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider block">
              Nợ quá hạn kỳ {periodLabel}
            </span>
            <span className="text-lg font-bold text-red-600 dark:text-red-400">
              {formatCurrency(totalOverdue)}
            </span>
          </div>
        </div>
        <div className="border-t border-zinc-100 dark:border-zinc-800 pt-2 text-[10px] space-y-0.5 text-zinc-500">
          <div className="flex justify-between text-[var(--customer-type-enterprise)]">
            <span>Doanh nghiệp:</span>
            <span className="font-semibold">{formatCurrency(totalOverdueDN)}</span>
          </div>
          <div className="flex justify-between text-black dark:text-zinc-100">
            <span>Hộ kinh doanh:</span>
            <span className="font-semibold">{formatCurrency(totalOverdueHKD)}</span>
          </div>
          {totalOverdueReview > 0n && (
            <div className="flex justify-between text-red-500 font-medium">
              <span>Cần rà soát:</span>
              <span>{formatCurrency(totalOverdueReview)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Prepaid Balance Card */}
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 flex flex-col justify-between gap-3">
        <div className="flex items-center gap-4">
          <WalletCards className="h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400" />
          <div>
            <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider block">
              Quỹ trả trước cuối {periodLabel}
            </span>
            <span className="text-lg font-bold text-zinc-900 dark:text-zinc-50" title={totalPrepaid === null ? "Giao dịch cũ chưa lưu phần phân bổ vào quỹ trả trước; cần đối soát để xác định số dư cuối kỳ." : undefined}>
              {formatPrepaid(totalPrepaid)}
            </span>
          </div>
        </div>
        <div className="border-t border-zinc-100 dark:border-zinc-800 pt-2 text-[10px] space-y-0.5 text-zinc-500">
          <div className="flex justify-between text-[var(--customer-type-enterprise)]">
            <span>Doanh nghiệp:</span>
            <span className="font-semibold">{formatPrepaid(totalPrepaidDN)}</span>
          </div>
          <div className="flex justify-between text-black dark:text-zinc-100">
            <span>Hộ kinh doanh:</span>
            <span className="font-semibold">{formatPrepaid(totalPrepaidHKD)}</span>
          </div>
          {(totalPrepaidReview === null || totalPrepaidReview > 0n) && (
            <div className="flex justify-between text-red-500 font-medium">
              <span>Cần rà soát:</span>
              <span>{formatPrepaid(totalPrepaidReview)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  </div>;
}
