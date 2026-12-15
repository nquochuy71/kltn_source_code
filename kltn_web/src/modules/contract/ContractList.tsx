"use client";

import Link from "next/link";
import { FileText, AlertTriangle, AlertCircle, Clock, Calendar } from "lucide-react";
import { formatDate, formatCurrency, daysUntil } from "@/lib/format";
import { EmptyState } from "@/components/common/EmptyState";
import { CONTRACT_STATUS_LABEL } from "@/modules/contract/constants";
import { DeleteContractButton } from "@/modules/contract/DeleteContractButton";
import { ContractFilters } from "@/modules/contract/ContractFilters";
import { contractLineageLabel } from "@/modules/contract/tree-util";
import { StatusBadge } from "@/components/common/StatusBadge";
import { erpButtonClass } from "@/components/ui/erp-button";
import { APP_UI } from "@/lib/app-ui";
import { Pagination } from "@/components/common/Pagination";
import { useCallback } from "react";
import { useDashboardQuery } from "@/components/shell/DashboardQuerySession";
import { DashboardDataState } from "@/components/shell/DashboardDataState";
import { getContractListAction } from "./contract-list-action";
import type { ContractListQuery } from "./contract-list-query";

const EXPIRY_CARD_CLASS = "rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950";

const STATUS_COLOR: Record<string, string> = {
  DRAFT: "border-[var(--status-inactive)] bg-[var(--status-inactive)] text-white",
  ACTIVE: "border-[var(--status-success)] bg-[var(--status-success)] text-white",
  EXPIRED: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300",
  TERMINATED: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300",
  RENEWED: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300",
};

export function ContractList({ query, revision }: { query: ContractListQuery; revision: string }) {
  const filters = JSON.stringify(query);
  const load = useCallback(async () => {
    const result = await getContractListAction(JSON.parse(filters));
    if (!result.ok || !result.data) throw new Error(result.ok ? "Không thể tải hợp đồng." : result.error);
    return result.data;
  }, [filters]);
  const { data, error, reload } = useDashboardQuery("contracts", filters, load, false, revision);
  if (!data) return <DashboardDataState label="Đang tải hợp đồng…" error={error} onRetry={reload} />;

  const { contractCount, total, visibleContracts, upcoming, permissions, countOverdue, count1Day, count10Days, count30Days, page, size } = data;
  const hasExpiringWarnings = countOverdue > 0 || count1Day > 0 || count10Days > 0 || count30Days > 0;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-zinc-500">{contractCount} hợp đồng hiện có trong hệ thống</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/contracts/mau-bieu"
            className={erpButtonClass("secondary", "md")}
            title="Quản lý và cập nhật 4 biểu mẫu Word hợp đồng & phụ lục"
          >
            <FileText className="h-3.5 w-3.5 text-brand-500" />
            Mẫu biểu hợp đồng
          </Link>
          {permissions.includes("contracts.create") && <Link href={APP_UI.contractCreate.href} className={erpButtonClass("primary", "md")}>
            + {APP_UI.contractCreate.label}
          </Link>}
        </div>
      </div>

      {/* Expiration Milestone Warnings Widget */}
      {hasExpiringWarnings && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className={EXPIRY_CARD_CLASS}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase text-red-800 dark:text-red-300">Đã quá hạn</span>
              <AlertCircle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            </div>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-bold tabular-nums text-red-900 dark:text-red-100">{countOverdue}</span>
              <span className="text-[11px] text-red-700 dark:text-red-400">hợp đồng</span>
            </div>
          </div>

          <div className={EXPIRY_CARD_CLASS}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase text-rose-800 dark:text-rose-300">Hết hạn &le; 24h</span>
              <Clock className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 animate-pulse" />
            </div>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-bold tabular-nums text-rose-900 dark:text-rose-100">{count1Day}</span>
              <span className="text-[11px] text-rose-700 dark:text-rose-400">hợp đồng (1 ngày)</span>
            </div>
          </div>

          <div className={EXPIRY_CARD_CLASS}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase text-amber-800 dark:text-amber-300">Hết hạn 2 - 10 ngày</span>
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-100">{count10Days}</span>
              <span className="text-[11px] text-amber-700 dark:text-amber-400">hợp đồng (Khẩn)</span>
            </div>
          </div>

          <div className={EXPIRY_CARD_CLASS}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase text-yellow-800 dark:text-yellow-300">Hết hạn 11 - 30 ngày</span>
              <Calendar className="h-5 w-5 shrink-0 text-yellow-600 dark:text-yellow-400" />
            </div>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-bold tabular-nums text-yellow-900 dark:text-yellow-100">{count30Days}</span>
              <span className="text-[11px] text-yellow-700 dark:text-yellow-400">hợp đồng</span>
            </div>
          </div>
        </div>
      )}

      <ContractFilters />

      {/* Fee Review Dashboard */}
      {upcoming.length > 0 && (
        <section className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/50 dark:bg-amber-950/10 p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-400">
            ⏰ Hợp đồng đến kỳ rà soát phí dịch vụ (30 ngày tới) — {upcoming.length} HĐ
          </h2>
          <div className="divide-y divide-amber-200/50 dark:divide-amber-900/30 text-xs">
            {upcoming.map((c) => {
              const dd = daysUntil(c.nextReviewDate);
              return (
                <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Link href={`/contracts/${c.id}`} className="font-bold text-brand-600 dark:text-brand-400 hover:underline">
                      {c.contractCode || "(Chưa đặt số HĐ)"}
                    </Link>
                    <span className="text-zinc-700 dark:text-zinc-300">
                      {c.customer.fileCode ? `[${c.customer.fileCode}] ` : ""}
                      {c.customer.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                      Ngày rà soát: {formatDate(c.nextReviewDate)}
                      {dd != null ? ` (${dd < 0 ? `quá hạn ${-dd} ngày` : `còn ${dd} ngày`})` : ""}
                    </span>
                    {c.customer.assignee?.name && (
                      <span className="text-zinc-500">Phụ trách: {c.customer.assignee.name}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      {contractCount === 0 ? (
        query.q || query.status || query.type ? (
          <EmptyState title="Không có hợp đồng khớp bộ lọc" description="Thử đổi từ khóa hoặc xóa lọc." />
        ) : (
          <EmptyState title="Chưa có hợp đồng" description="Tạo hợp đồng dịch vụ đầu tiên và xuất file Word tự động." />
        )
      ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-zinc-50 dark:bg-zinc-900/50 text-xs font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-100 dark:border-zinc-800">
                  <th className="px-6 py-4">Số HĐ</th>
                  <th className="whitespace-nowrap px-6 py-4">Mã KH</th>
                  <th className="px-6 py-4">Khách hàng</th>
                  <th className="px-6 py-4">Loại HĐ</th>
                  <th className="px-6 py-4 text-right">Tổng phí</th>
                  <th className="whitespace-nowrap px-6 py-4">Ngày ký</th>
                  <th className="whitespace-nowrap px-6 py-4">Thời hạn</th>
                  <th className="px-6 py-4">Trạng thái</th>
                  <th className="px-6 py-4"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {visibleContracts.map(({ node: c, depth, addendumEligible }) => {
                  const ddReview = daysUntil(c.nextReviewDate);
                  const kind = contractLineageLabel(c.docType, c.parentContractId, depth === 0);

                  const diffDays = daysUntil(c.expireAt);

                  return (
                    <tr key={c.id} className="relative transition-colors hover:bg-brand-50/60 focus-within:bg-brand-50/60 dark:hover:bg-zinc-900/20 dark:focus-within:bg-zinc-900/20">
                      <td className="px-6 py-4">
                        <span className="flex items-center gap-1.5" style={{ paddingLeft: depth * 20 }}>
                          {depth > 0 && <span className="select-none text-zinc-400">└─</span>}
                          <Link
                            href={`/contracts/${c.id}`}
                            prefetch={false}
                            className="font-semibold text-brand-600 hover:underline after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-brand-400"
                          >
                            {c.contractCode || "(Chưa đặt số HĐ)"}
                          </Link>
                          {kind !== "HĐ" && (
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider border ${
                                c.docType === "PHU_LUC"
                                  ? "bg-violet-50 text-violet-600 border-violet-200 dark:bg-violet-950/20 dark:text-violet-400 dark:border-violet-900/50"
                                  : "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-950/20 dark:text-blue-400 dark:border-blue-900/50"
                              }`}
                            >
                              {kind}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-zinc-700 dark:text-zinc-300">
                        {c.customer.fileCode || "—"}
                      </td>
                      <td className="px-6 py-4 text-zinc-700 dark:text-zinc-300">
                        {c.customer.name}
                      </td>
                      <td className="px-6 py-4 text-xs text-zinc-500">
                        {c.contractType === "VU_VIEC" ? "Vụ việc" : "Định kỳ"}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-right font-bold tabular-nums text-zinc-800 dark:text-zinc-200">
                        {c.grossFee != null ? formatCurrency(c.grossFee) : "—"}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        {formatDate(c.signedAt) || "—"}
                      </td>
                      <td className="px-6 py-4 text-xs whitespace-nowrap">
                        {/* Expiration Milestone Badges */}
                        {diffDays != null && (
                          <div>
                            {diffDays < 0 ? (
                              <span className="inline-flex items-center gap-1 rounded bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-300 text-[10px] font-bold px-1.5 py-0.5 border border-red-300/80">
                                Quá hạn {-diffDays} ngày ({formatDate(c.expireAt)})
                              </span>
                            ) : diffDays <= 1 ? (
                              <span className="inline-flex items-center gap-1 rounded bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-200 text-[10px] font-extrabold px-1.5 py-0.5 border border-rose-400 animate-pulse">
                                Hết hạn ngày mai! (1 ngày)
                              </span>
                            ) : diffDays <= 10 ? (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-200 text-[10px] font-bold px-1.5 py-0.5 border border-amber-400">
                                Còn {diffDays} ngày (Khẩn)
                              </span>
                            ) : diffDays <= 30 ? (
                              <span className="inline-flex items-center gap-1 rounded bg-yellow-100 dark:bg-yellow-950/70 text-yellow-800 dark:text-yellow-200 text-[10px] font-semibold px-1.5 py-0.5 border border-yellow-300">
                                Còn {diffDays} ngày ({formatDate(c.expireAt)})
                              </span>
                            ) : (
                              <span className="text-[10px] text-zinc-400 block">
                                Hạn: {formatDate(c.expireAt)}
                              </span>
                            )}
                          </div>
                        )}

                        {c.nextReviewDate && (
                          <div
                            className={`text-[10px] mt-0.5 ${
                              ddReview != null && ddReview <= 30
                                ? "font-bold text-amber-600 dark:text-amber-400"
                                : "text-zinc-400"
                            }`}
                          >
                            Rà soát: {formatDate(c.nextReviewDate)}
                            {ddReview != null ? ` (${ddReview < 0 ? `quá ${-ddReview}n` : `còn ${ddReview}n`})` : ""}
                          </div>
                        )}
                        {diffDays == null && !c.nextReviewDate && <span className="text-zinc-400">—</span>}
                      </td>
                      <td className="px-6 py-4">
                        <StatusBadge
                          colorClass={STATUS_COLOR[c.status ?? "DRAFT"] ?? STATUS_COLOR.DRAFT}
                          label={CONTRACT_STATUS_LABEL[c.status ?? "DRAFT"] ?? c.status ?? "Nháp"}
                          className="min-w-max whitespace-nowrap"
                        />
                      </td>
                      <td className="px-6 py-4 text-right">
                        <span className="inline-flex items-center gap-3 [&>button]:relative [&>button]:z-10">
                          {depth === 0 && c.docType === "PHU_LUC" && c.refContractNo && <span className="text-xs text-zinc-500">Theo HĐ {c.refContractNo}</span>}
                          {permissions.includes("contracts.create") && addendumEligible && (
                            <Link
                              href={`/contracts/new?parentId=${c.id}`}
                              className="relative z-10 text-xs font-semibold text-brand-500 hover:text-brand-600 hover:underline"
                            >
                              ＋ Phụ lục
                            </Link>
                          )}
                          {c.status === "DRAFT" && permissions.includes("contracts.delete") && <DeleteContractButton id={c.id} code={c.contractCode} />}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
      )}
        <Pagination page={page} total={total} size={size} />
      </div>
    </div>
  );
}
