"use client";

import { useState, useMemo } from "react";
import { SerializedLead } from "./LeadCard";
import { KANBAN_COLUMNS } from "./KanbanColumn";
import { LeadStatus } from "@prisma/client";
import {
  formatCurrency,
  formatDate,
  SERVICE_STATUS_LABEL,
  SERVICE_STATUS_COLOR,
} from "@/lib/format";
import {
  Building2,
  User,
  CheckCircle2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Layers,
} from "lucide-react";
import Link from "next/link";
import { TablePagination } from "@/components/ui/table-pagination";
import { CustomerProfilePopover } from "@/modules/crm/CustomerProfilePopover";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";

type SortField = "createdAt" | "value" | "title" | "companyName";
type SortOrder = "asc" | "desc";

const TABLE_STAGE_COLOR: Record<LeadStatus, string> = {
  NEW: "border-blue-500 text-blue-700 dark:border-blue-400 dark:text-blue-300",
  QUALIFYING: "border-amber-500 text-amber-700 dark:border-amber-400 dark:text-amber-300",
  QUOTED: "border-violet-500 text-violet-700 dark:border-violet-400 dark:text-violet-300",
  WAITING_SIGN: "border-zinc-500 text-zinc-700 dark:border-zinc-400 dark:text-zinc-300",
  WON: "border-brand-500 text-brand-700 dark:border-brand-400 dark:text-brand-300",
  LOST: "border-red-500 text-red-700 dark:border-red-400 dark:text-red-300",
};

export function SalesTableView({
  leads,
  onOpenDetails,
  onConvertLead,
  onStatusChange,
  filterKey = "",
}: {
  leads: SerializedLead[];
  filterKey?: string;
  onOpenDetails: (lead: SerializedLead) => void;
  onConvertLead: (lead: SerializedLead) => void;
  onStatusChange?: (leadId: string, targetStatus: LeadStatus) => Promise<void>;
  assignees: { id: string; name: string; role: string }[];
}) {
  const [statusTab, setStatusTab] = useState<string>("ALL");
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [pagination, setPagination] = useState({ filterKey, page: 1 });
  if (pagination.filterKey !== filterKey) setPagination({ filterKey, page: 1 });
  const page = pagination.filterKey === filterKey ? pagination.page : 1;
  const setPage = (nextPage: number) => setPagination({ filterKey, page: nextPage });
  const [pageSize, setPageSize] = useState<number>(10);

  // Thống kê số lượng theo từng trạng thái cho Sub-Tabs
  const countsByStatus = useMemo(() => {
    const counts: Record<string, number> = { ALL: leads.length };
    KANBAN_COLUMNS.forEach((col) => {
      counts[col.id] = 0;
    });
    leads.forEach((l) => {
      if (counts[l.status] !== undefined) {
        counts[l.status]++;
      }
    });
    return counts;
  }, [leads]);

  // Lọc theo Sub-Tab trạng thái
  const filteredByStatus = useMemo(() => {
    if (statusTab === "ALL") return leads;
    return leads.filter((l) => l.status === statusTab);
  }, [leads, statusTab]);

  // Sắp xếp
  const sortedLeads = useMemo(() => {
    const list = [...filteredByStatus];
    list.sort((a, b) => {
      let comparison = 0;
      if (sortField === "createdAt") {
        const dateA = new Date(a.createdAt).getTime();
        const dateB = new Date(b.createdAt).getTime();
        comparison = dateA - dateB;
      } else if (sortField === "value") {
        comparison = a.value - b.value;
      } else if (sortField === "title") {
        comparison = a.title.localeCompare(b.title, "vi");
      } else if (sortField === "companyName") {
        const nameA = a.companyName || "";
        const nameB = b.companyName || "";
        comparison = nameA.localeCompare(nameB, "vi");
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });
    return list;
  }, [filteredByStatus, sortField, sortOrder]);

  // Phân trang
  const totalItems = sortedLeads.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * pageSize;
  const paginatedLeads = sortedLeads.slice(startIndex, startIndex + pageSize);

  const handleSort = (field: SortField) => {
    setPage(1);
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("desc");
    }
  };

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-zinc-400 opacity-60" />;
    }
    return sortOrder === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-brand-500 font-bold" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-brand-500 font-bold" />
    );
  };

  return (
    <div className="space-y-4">
      {/* Sub-Tabs Status Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin border-b border-zinc-200 dark:border-zinc-800">
        <button
          onClick={() => {
            setStatusTab("ALL");
            setPage(1);
          }}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-t-xl text-xs font-semibold whitespace-nowrap transition-all border-b-2 ${
            statusTab === "ALL"
              ? "border-brand-500 text-brand-600 dark:text-brand-400 bg-brand-50/50 dark:bg-brand-950/30"
              : "border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900"
          }`}
        >
          <span>Tất cả cơ hội</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
              statusTab === "ALL"
                ? "bg-brand-500 text-white"
                : "bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
            }`}
          >
            {countsByStatus["ALL"] || 0}
          </span>
        </button>

        {KANBAN_COLUMNS.map((col) => {
          const isSelected = statusTab === col.id;
          const count = countsByStatus[col.id] || 0;
          return (
            <button
              key={col.id}
              onClick={() => {
                setStatusTab(col.id);
                setPage(1);
              }}
              className={`flex items-center gap-2 px-3 py-2 rounded-t-xl text-xs font-semibold whitespace-nowrap transition-all border-b-2 ${
                isSelected
                  ? "border-brand-500 text-brand-600 dark:text-brand-400 bg-brand-50/50 dark:bg-brand-950/30"
                  : "border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900"
              }`}
            >
              <span>{col.title}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                  isSelected
                    ? "bg-brand-500 text-white"
                    : count > 0
                    ? "bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                    : "bg-zinc-100 dark:bg-zinc-800/50 text-zinc-400"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Table Container */}
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/75 dark:bg-zinc-900/60 text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider">
                <th className="py-3.5 pl-4 pr-3 text-center w-12">#</th>
                <th
                  onClick={() => handleSort("title")}
                  className="py-3.5 px-3 cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Cơ hội & Khách hàng</span>
                    {getSortIcon("title")}
                  </div>
                </th>
                <th className="py-3.5 px-3">Dịch vụ quan tâm</th>
                <th
                  onClick={() => handleSort("value")}
                  className="py-3.5 px-3 text-right cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Giá trị cơ hội</span>
                    {getSortIcon("value")}
                  </div>
                </th>
                <th className="py-3.5 px-3">Giai đoạn</th>
                <th className="py-3.5 px-3">Phụ trách</th>
                <th className="py-3.5 px-3 text-center">Kỳ bắt đầu</th>
                <th
                  onClick={() => handleSort("createdAt")}
                  className="py-3.5 px-3 cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Ngày tạo</span>
                    {getSortIcon("createdAt")}
                  </div>
                </th>
                <th className="py-3.5 pl-3 pr-4 text-center w-28">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {paginatedLeads.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-16 text-center text-zinc-500 dark:text-zinc-400">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <div className="h-12 w-12 rounded-lg bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center text-zinc-400">
                        <Layers className="h-6 w-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                          Chưa có cơ hội bán hàng
                        </p>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedLeads.map((lead, idx) => {
                  const columnConfig = KANBAN_COLUMNS.find((c) => c.id === lead.status);
                  const isWon = lead.status === "WON";
                  const isLost = lead.status === "LOST";
                  const stageColor =
                    TABLE_STAGE_COLOR[lead.status as LeadStatus] ||
                    "border-zinc-500 text-zinc-800 dark:text-zinc-200";
                  const customerDisplayName = lead.linkedCustomer?.name || lead.companyName || lead.contactName || "Chưa có tên khách hàng";
                  const customerNameClass = `inline-flex items-center gap-1 text-[11px] font-medium transition-colors ${
                    lead.customerType === "DOANH_NGHIEP"
                      ? "text-blue-600 dark:text-blue-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`;

                  return (
                    <tr
                      key={lead.id}
                      onClick={(event) => {
                        if (event.defaultPrevented || (event.target instanceof Element && event.target.closest("a, button, input, select, textarea, [data-row-action]"))) return;
                        onOpenDetails(lead);
                      }}
                      className="cursor-pointer hover:bg-zinc-50/80 dark:hover:bg-zinc-900/50 transition-colors group"
                    >
                      {/* STT */}
                      <td className="py-3.5 pl-4 pr-3 text-center text-xs font-mono text-zinc-400">
                        {startIndex + idx + 1}
                      </td>

                      {/* Cơ hội & Tên Doanh Nghiệp */}
                      <td className="py-3.5 px-3 max-w-[280px]">
                        <div className="space-y-1">
                          <Link
                            href={`/sales/${lead.id}`}
                            className="font-semibold text-zinc-900 dark:text-zinc-100 hover:text-brand-600 dark:hover:text-brand-400 text-left transition-colors flex items-center gap-1.5"
                          >
                            <span className="line-clamp-1">{lead.title}</span>
                          </Link>

                          <div data-row-action className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                            <CustomerProfilePopover customer={{
                              id: lead.linkedCustomer?.id, name: customerDisplayName,
                              phone: lead.contactPhone, email: lead.contactEmail, taxCode: lead.taxCode,
                            }} className={customerNameClass}>
                              {lead.customerType === "DOANH_NGHIEP" ? <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                : <User className="h-3 w-3 shrink-0" aria-hidden="true" />}
                              <span className="truncate">{customerDisplayName}</span>
                            </CustomerProfilePopover>

                            {lead.linkedCustomer && (
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded ${
                                  SERVICE_STATUS_COLOR[lead.linkedCustomer.serviceStatus] || "bg-zinc-100 text-zinc-700"
                                }`}
                              >
                                {SERVICE_STATUS_LABEL[lead.linkedCustomer.serviceStatus] || lead.linkedCustomer.serviceStatus}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Dịch vụ quan tâm */}
                      <td className="py-3.5 px-3 max-w-[200px]">
                        {lead.items && lead.items.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {lead.items.slice(0, 2).map((it, i) => (
                              <span
                                key={i}
                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[11px] font-medium"
                              >
                                <span className="truncate max-w-[120px]">{it.serviceName}</span>
                              </span>
                            ))}
                            {lead.items.length > 2 && (
                              <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500 text-[10px] font-bold">
                                +{lead.items.length - 2}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-zinc-400 text-xs italic">Chưa chọn dịch vụ</span>
                        )}
                      </td>

                      {/* Giá trị cơ hội */}
                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        <div className="space-y-0.5">
                          <span className="font-bold text-zinc-900 dark:text-zinc-100">
                            {formatCurrency(lead.value)}
                          </span>
                          {lead.items && lead.items.length > 0 && (
                            <div className="text-[10px] text-zinc-400">
                              {lead.items.length} gói dịch vụ
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Giai đoạn / Trạng thái */}
                      <td data-row-action className="py-3.5 px-3 whitespace-nowrap">
                        {onStatusChange ? (
                          <select
                            value={lead.status}
                            onChange={(e) => onStatusChange(lead.id, e.target.value as LeadStatus)}
                            className={`min-h-8 rounded-md border-2 bg-white px-3.5 py-1 text-xs font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-500/30 dark:bg-zinc-950 ${
                              stageColor
                            }`}
                          >
                            {KANBAN_COLUMNS.map((col) => (
                              <option key={col.id} value={col.id} className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">
                                {col.title}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`inline-flex min-h-8 items-center rounded-md border-2 bg-white px-3.5 py-1 text-xs font-semibold dark:bg-zinc-950 ${
                              stageColor
                            }`}
                          >
                            {columnConfig?.title || lead.status}
                          </span>
                        )}
                      </td>

                      {/* Phụ trách */}
                      <td data-row-action className="py-3.5 px-3 whitespace-nowrap">
                        {lead.assignee ? (
                          <UserProfilePopover assignee={lead.assignee} className="text-xs" />
                        ) : (
                          <span className="text-zinc-400 text-xs italic">Chưa gán</span>
                        )}
                      </td>

                      {/* Kỳ bắt đầu */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap">
                        {lead.firstTaxPeriod ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                            {lead.firstTaxPeriod}
                          </span>
                        ) : (
                          <span className="text-zinc-400 text-xs">—</span>
                        )}
                      </td>

                      {/* Ngày tạo */}
                      <td className="py-3.5 px-3 text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                        {formatDate(lead.createdAt)}
                      </td>

                      {/* Thao tác */}
                      <td className="py-3.5 pl-3 pr-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          {/* Nút Chốt thành Khách hàng */}
                          {!isLost && (
                            <button
                              onClick={() => onConvertLead(lead)}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                isWon
                                  ? "text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/40"
                                  : "text-zinc-400 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/40"
                              }`}
                              title={isWon ? "Xem/Cập nhật hồ sơ Khách hàng đã chốt" : "Chốt thành Khách hàng & Hợp đồng"}
                            >
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                          )}

                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination page={currentPage} total={totalItems} pageSize={pageSize}
          onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
      </div>
    </div>
  );
}
