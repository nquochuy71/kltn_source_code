"use client";

import Link from "next/link";
import { ServiceStatusBadge, StatusBadge } from "@/components/common/StatusBadge";
import { CustomerQuickViewDrawer } from "@/modules/crm/CustomerQuickViewDrawer";
import { CustomerFilters } from "@/modules/crm/CustomerFilters";
import { Code } from "@/components/common/Money";
import { EmptyState } from "@/components/common/EmptyState";
import { Pagination } from "@/components/common/Pagination";
import { cn } from "@/lib/utils";
import { erpButtonClass } from "@/components/ui/erp-button";
import { formatDate } from "@/lib/format";
import { BriefcaseBusiness, CheckSquare, ExternalLink, FileText, UserRound, Eye } from "lucide-react";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";
import { useCallback } from "react";
import { useDashboardQuery } from "@/components/shell/DashboardQuerySession";
import { DashboardDataState } from "@/components/shell/DashboardDataState";
import { getCustomerListAction } from "./customer-list-action";
import { customerColumns as COLS, type CustomerListQuery } from "./customer-list-query";

type SP = CustomerListQuery & { detail?: string };

function customerListHref(sp: SP, detail?: string): string {
  const params = new URLSearchParams();
  const keys: Array<Exclude<keyof SP, "detail">> = [
    "q", "status", "assignee", "scope", "review", "page", "size", "sort", "dir",
  ];
  for (const key of keys) {
    const value = sp[key];
    if (value) params.set(key, value);
  }
  if (detail) params.set("detail", detail);
  const query = params.toString();
  return query ? `/customers?${query}` : "/customers";
}

export function CustomerList({ query, detail, revision }: { query: CustomerListQuery; detail?: string; revision: string }) {
  const filters = JSON.stringify(query);
  const load = useCallback(async () => {
    const result = await getCustomerListAction(JSON.parse(filters));
    if (!result.ok || !result.data) throw new Error(result.ok ? "Không thể tải khách hàng." : result.error);
    return result.data;
  }, [filters]);
  const { data, error, reload } = useDashboardQuery("customers", filters, load, false, revision);
  if (!data) return <DashboardDataState label="Đang tải khách hàng…" error={error} onRetry={reload} />;

  const { customers, assignees, userId, canEdit, canViewAll, hasSubordinates, sortKey, dir, page, size, total } = data;
  const sp = query;
  const selectedCustomer = detail
    ? customers.find((customer) => customer.id === detail)
    : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-zinc-500">{total} khách hàng trong phạm vi quản lý</p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <>
              <Link
                href="/customers/import"
                className={erpButtonClass("secondary", "md")}
              >
                Nhập Excel
              </Link>
              <Link
                href="/customers/new"
                className={erpButtonClass("primary", "md")}
              >
                + Thêm khách hàng
              </Link>
            </>
          )}
        </div>
      </div>

      <CustomerFilters
        assignees={assignees}
        canViewAll={canViewAll}
        hasSubordinates={hasSubordinates}
      />

      <div className="min-w-0">
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-zinc-50 dark:bg-zinc-900/50 text-xs font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-100 dark:border-zinc-800">
              <tr>
                {COLS.map((col) => {
                  const active = sortKey === col.key;
                  const p = new URLSearchParams();
                  if (sp.q) p.set("q", sp.q);
                  if (sp.status) p.set("status", sp.status);
                  if (sp.assignee) p.set("assignee", sp.assignee);
                  if (sp.scope) p.set("scope", sp.scope);
                  p.set("sort", col.key);
                  p.set("dir", active && dir === "asc" ? "desc" : "asc");
                  return (
                    <th key={col.key} className="px-6 py-4">
                      <Link href={`/customers?${p.toString()}`} className={cn("inline-flex items-center gap-1 hover:text-zinc-800 dark:hover:text-zinc-200", active && "text-brand-500 font-semibold")}>
                        {col.label}
                        <span className="text-[10px] opacity-75">{active ? (dir === "asc" ? " ▲" : " ▼") : " ↕"}</span>
                      </Link>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {customers.map((c) => (
                <tr key={c.id} className={cn(
                  "hover:bg-zinc-50/50 dark:hover:bg-zinc-900/20 transition-colors",
                  selectedCustomer?.id === c.id && "bg-brand-50/60 dark:bg-brand-950/20",
                )}>
                  <td className="px-6 py-4 font-semibold text-zinc-900 dark:text-zinc-100">
                    {c.fileCode ?? "—"}
                  </td>
                  <td className="px-6 py-4">
                    <Link
                      href={`/customers/${c.id}`}
                      className="font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                    >
                      {c.name}
                    </Link>
                    <Link href={customerListHref(sp, c.id)} scroll={false}
                      aria-label={`Xem nhanh ${c.name}`} aria-haspopup="dialog" title="Xem nhanh"
                      className="ml-2 inline-flex rounded-md p-1.5 align-middle text-zinc-500 hover:bg-brand-50 hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500">
                      <Eye className="h-4 w-4" />
                    </Link>
                    {c.needsReview && (
                      <StatusBadge
                        className="ml-2"
                        colorClass="border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300"
                        label="Cần rà soát"
                      />
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {c.taxCode ? (
                      <Code>{c.taxCode}</Code>
                    ) : c.identityCard ? (
                      <span className="text-zinc-800 dark:text-zinc-200 font-medium">{c.identityCard} <span className="text-[10px] text-zinc-400 font-normal">(CCCD)</span></span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <ServiceStatusBadge value={c.serviceStatus} />
                  </td>
                  <td className="px-6 py-4 text-xs space-y-1">
                    {c.assignee && (
                      <div className="flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200">
                        <span className="font-semibold text-[10px] px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500">PT</span>
                        <UserProfilePopover
                          assignee={{
                            id: c.assignee.id,
                            name: c.assignee.name,
                            email: c.assignee.email,
                            role: c.assignee.role,
                            department: c.assignee.department?.name ?? null,
                            position: c.assignee.position?.name ?? c.assignee.employeeProfile?.position ?? null,
                            avatarUrl: c.assignee.employeeProfile?.avatarKey ? `/api/files/${c.assignee.employeeProfile.avatarKey}` : null,
                          }}
                          viewerUserId={userId}
                          trigger={<span className="cursor-pointer hover:underline hover:text-brand-600 font-medium">{c.assignee.name}</span>}
                        />
                      </div>
                    )}
                    {c.manager && (
                      <div className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 text-[11px]">
                        <span className="font-semibold text-[10px] px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500">QL</span>
                        <UserProfilePopover
                          assignee={{
                            id: c.manager.id,
                            name: c.manager.name,
                            email: c.manager.email,
                            role: c.manager.role,
                            department: c.manager.department?.name ?? null,
                            position: c.manager.position?.name ?? c.manager.employeeProfile?.position ?? null,
                            avatarUrl: c.manager.employeeProfile?.avatarKey ? `/api/files/${c.manager.employeeProfile.avatarKey}` : null,
                          }}
                          viewerUserId={userId}
                          trigger={<span className="cursor-pointer hover:underline hover:text-brand-600">{c.manager.name}</span>}
                        />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {customers.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon="🏢"
                      title="Chưa có khách hàng"
                      description="Không tìm thấy khách hàng nào khớp bộ lọc, hoặc thử thêm mới."
                      actionLabel="+ Thêm khách hàng"
                      actionHref="/customers/new"
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} total={total} size={size} />
      </div>
      {selectedCustomer && (
        <CustomerQuickViewDrawer
          title={selectedCustomer.name}
          summary={`${selectedCustomer.fileCode ?? "Chưa có mã KH"} · ${selectedCustomer.taxCode ?? selectedCustomer.identityCard ?? "Chưa có định danh"}`}
          closeHref={customerListHref(sp)}
        >
          <div className="space-y-5 p-5">
            <ServiceStatusBadge value={selectedCustomer.serviceStatus} />

            <section className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Thông tin chung</h3>
              <dl className="space-y-2.5 text-sm">
                <div className="flex items-start gap-2.5">
                  <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  <div><dt className="text-xs text-zinc-500">Loại khách hàng</dt><dd className="font-medium text-zinc-800 dark:text-zinc-200">{selectedCustomer.customerType === "DOANH_NGHIEP" ? "Doanh nghiệp" : "Hộ kinh doanh"}</dd></div>
                </div>
                <div className="flex items-start gap-2.5">
                  <BriefcaseBusiness className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  <div><dt className="text-xs text-zinc-500">Người phụ trách</dt><dd className="font-medium text-zinc-800 dark:text-zinc-200">{selectedCustomer.assignee?.name ?? "Chưa gán"}</dd></div>
                </div>
                <div className="flex items-start gap-2.5">
                  <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  <div><dt className="text-xs text-zinc-500">Quản lý</dt><dd className="font-medium text-zinc-800 dark:text-zinc-200">{selectedCustomer.manager?.name ?? "Chưa gán"}</dd></div>
                </div>
                <div className="flex items-start gap-2.5">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  <div><dt className="text-xs text-zinc-500">Ngày tạo</dt><dd className="font-medium text-zinc-800 dark:text-zinc-200">{formatDate(selectedCustomer.createdAt)}</dd></div>
                </div>
              </dl>
            </section>

            <section className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-zinc-500">Hồ sơ liên quan</h3>
              <div className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
                <div className="flex items-center justify-between py-2"><span className="inline-flex items-center gap-2 text-zinc-600 dark:text-zinc-300"><FileText className="h-4 w-4 text-zinc-400" />Hợp đồng</span><strong>{selectedCustomer._count.contracts}</strong></div>
                <div className="flex items-center justify-between py-2"><span className="inline-flex items-center gap-2 text-zinc-600 dark:text-zinc-300"><CheckSquare className="h-4 w-4 text-zinc-400" />Công việc</span><strong>{selectedCustomer._count.tasks}</strong></div>
                <div className="flex items-center justify-between py-2"><span className="inline-flex items-center gap-2 text-zinc-600 dark:text-zinc-300"><BriefcaseBusiness className="h-4 w-4 text-zinc-400" />Dịch vụ</span><strong>{selectedCustomer._count.recurringServices}</strong></div>
              </div>
            </section>

            <Link href={`/customers/${selectedCustomer.id}`} className={erpButtonClass("primary", "md", "w-full")}>
              Mở hồ sơ đầy đủ <ExternalLink className="h-4 w-4" />
            </Link>
          </div>
        </CustomerQuickViewDrawer>
      )}
      </div>
    </div>
  );
}
