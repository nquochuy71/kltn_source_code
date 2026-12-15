"use client";

import { useId, useState } from "react";
import { ArrowDown, ArrowDownUp, ArrowUp, LoaderCircle } from "lucide-react";
import { TablePagination } from "@/components/ui/table-pagination";
import { pageCount } from "@/lib/pagination";
import {
  completionRate, EMPTY_PERFORMANCE_COUNTS,
  type EmployeePerformanceResult, type EmployeePerformanceRow,
} from "../employee-performance";
import type { DashboardFilterValues, FilterControl } from "../table-capabilities";
import type { MetricWidgetConfig } from "../types";
import { DashboardFilterBar } from "./DashboardFilterBar";
import { CartesianChartWidget } from "./widgets/CartesianChartWidget";
import { MetricCardWidget } from "./widgets/MetricCardWidget";
import { WidgetErrorState } from "./widgets/WidgetErrorState";

const metrics = [
  { key: "total", name: "Tổng việc", scheme: "brand" },
  { key: "completed", name: "Hoàn thành", scheme: "emerald" },
  { key: "early", name: "Hoàn thành sớm hạn", scheme: "emerald" },
  { key: "onTime", name: "Hoàn thành đúng hạn", scheme: "indigo" },
  { key: "late", name: "Hoàn thành trễ hạn", scheme: "rose" },
  { key: "overdue", name: "Đang quá hạn", scheme: "amber" },
  { key: "unfinished", name: "Chưa hoàn thành", scheme: "brand" },
] as const satisfies readonly { key: keyof typeof EMPTY_PERFORMANCE_COUNTS; name: string; scheme: MetricWidgetConfig["displayConfig"]["colorScheme"] }[];

const labels = {
  total: "Tổng việc", completed: "Hoàn thành", early: "Sớm hạn", onTime: "Đúng hạn",
  late: "Trễ hạn", overdue: "Đang quá hạn", unfinished: "Chưa hoàn thành", rate: "Tỷ lệ hoàn thành",
};
const chartColors = {
  total: "var(--color-brand-500)", early: "var(--color-emerald-500)", onTime: "var(--color-blue-500)",
  late: "var(--color-rose-500)", overdue: "var(--color-amber-500)", unfinished: "var(--color-zinc-500)",
};
const overviewKeys = ["total", "early", "onTime", "late"] as const;
const detailKeys = ["early", "onTime", "late", "overdue", "unfinished"] as const;
const allEmployees = "Tất cả nhân viên";
const number = new Intl.NumberFormat("vi-VN");
const percent = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const buttonClass = "inline-flex h-9 items-center justify-center rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-brand-700 hover:bg-brand-50";

function employeeLabel(row: EmployeePerformanceRow): string {
  return row.code ? `${row.name} (${row.code})` : row.name;
}

function normalizeSearch(value: string): string {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").trim();
}

type SortKey = "total" | "late" | "rate";
function isSortKey(key: keyof typeof labels): key is SortKey {
  return key === "total" || key === "late" || key === "rate";
}

function EmployeePerformanceTable({ rows, employeeId, onSelect }: {
  rows: EmployeePerformanceRow[]; employeeId: string; onSelect: (id: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; direction: "asc" | "desc" }>({ key: "total", direction: "desc" });
  const [pageSize, setPageSize] = useState(25);
  const [paging, setPaging] = useState({ page: 1, employeeId });
  const sortValue = (row: EmployeePerformanceRow) => sort.key === "rate" ? completionRate(row) : row[sort.key];
  const sorted = [...rows].sort((a, b) => (sortValue(a) - sortValue(b)) * (sort.direction === "asc" ? 1 : -1)
    || a.name.localeCompare(b.name, "vi") || a.employeeId.localeCompare(b.employeeId));
  const selectedIndex = sorted.findIndex((row) => row.employeeId === employeeId);
  const selectedPage = selectedIndex >= 0 ? Math.floor(selectedIndex / pageSize) + 1 : 1;
  const currentPage = Math.min(paging.employeeId === employeeId ? paging.page : selectedPage, pageCount(rows.length, pageSize));

  return <section className="min-w-0 rounded-lg border border-zinc-200 bg-white">
    <h2 className="border-b border-zinc-100 px-5 py-4 text-sm font-semibold text-zinc-900">Bảng tổng hợp theo nhân viên</h2>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[940px] text-sm">
        <thead className="bg-zinc-50 text-xs text-zinc-600">
          <tr>
            <th scope="col" className="px-5 py-3 text-left font-semibold">Nhân viên</th>
            {([...metrics.map((metric) => metric.key), "rate"] as const).map((key) => {
              const direction = sort.key === key ? sort.direction : undefined;
              const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowDownUp;
              return <th key={key} scope="col" aria-sort={direction ? direction === "asc" ? "ascending" : "descending" : undefined}
                className="whitespace-nowrap px-3 py-3 text-right font-semibold">
                {isSortKey(key) ? <button type="button" className="inline-flex items-center gap-1 hover:text-brand-700" onClick={() => {
                  setSort({ key, direction: direction === "desc" ? "asc" : "desc" });
                  setPaging({ page: 1, employeeId });
                }}>{labels[key]} <Icon className="h-3 w-3" aria-hidden="true" /></button> : labels[key]}
              </th>;
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((row) => {
            const selected = row.employeeId === employeeId;
            return <tr key={row.employeeId} onClick={() => onSelect(row.employeeId)}
              className={`cursor-pointer ${selected ? "bg-brand-50" : "hover:bg-zinc-50"}`}>
              <th scope="row" className="px-5 py-3 text-left font-medium text-zinc-900">
                <button type="button" aria-pressed={selected} className="rounded text-left hover:text-brand-700 focus-visible:outline-brand-500">
                  {row.name}{row.code && <span className="ml-2 text-xs font-normal text-zinc-500">{row.code}</span>}
                </button>
              </th>
              {metrics.map(({ key }) => <td key={key} className="px-3 py-3 text-right tabular-nums">{number.format(row[key])}</td>)}
              <td className="px-3 py-3 text-right font-semibold tabular-nums">{percent.format(completionRate(row))}%</td>
            </tr>;
          })}
          {!rows.length && <tr><td colSpan={9} className="p-8 text-center text-zinc-500">Không có nhân viên trong phạm vi xem.</td></tr>}
        </tbody>
      </table>
    </div>
    {rows.length > 0 && <TablePagination page={currentPage} total={rows.length} pageSize={pageSize}
      onPageChange={(nextPage) => setPaging({ page: nextPage, employeeId })}
      onPageSizeChange={(size) => { setPageSize(size); setPaging({ page: 1, employeeId }); }} />}
  </section>;
}

export function EmployeePerformanceDashboard({ result, loading, periodFilter, filters, onPeriodChange, onApply, onReset }: {
  result: EmployeePerformanceResult;
  loading: boolean;
  periodFilter?: FilterControl;
  filters: DashboardFilterValues;
  onPeriodChange: (key: string, value: string) => void;
  onApply: () => void;
  onReset: () => void;
}) {
  const id = useId();
  const [employeeId, setEmployeeId] = useState("");
  const [search, setSearch] = useState("");
  const [chartRange, setChartRange] = useState<"top" | "all">("top");
  const rows = result.success ? result.rows : [];
  const selected = rows.find((row) => row.employeeId === employeeId);
  const query = normalizeSearch(search);
  const filteredEmployees = rows.filter((row) => row === selected || normalizeSearch(employeeLabel(row)).includes(query));
  const aggregate = selected ?? rows.reduce((totals, row) => {
    for (const { key } of metrics) totals[key] += row[key];
    return totals;
  }, { ...EMPTY_PERFORMANCE_COUNTS });
  const missingTiming = aggregate.completed - aggregate.early - aggregate.onTime - aggregate.late;
  const rankedRows = [...rows].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "vi"));
  const chartRows = selected ? [selected] : rankedRows.slice(0, chartRange === "top" ? 10 : undefined);
  const seriesKeys = selected ? detailKeys : overviewKeys;

  function chooseEmployee(next: string) {
    setEmployeeId(next);
    setSearch("");
  }

  return <div className="min-w-0 space-y-5" aria-busy={loading}>
    <DashboardFilterBar id={id} definitions={periodFilter ? [periodFilter] : []} values={filters} disabled={loading}
      onChange={onPeriodChange} onApply={onApply} onReset={() => { chooseEmployee(""); setChartRange("top"); onReset(); }}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-60 max-w-full space-y-1">
          <label htmlFor={`${id}-employee`} className="block text-xs font-medium text-zinc-500">Nhân viên</label>
          <select id={`${id}-employee`} value={selected?.employeeId ?? ""} disabled={loading || !result.success}
            onChange={(event) => chooseEmployee(event.target.value)}
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-60">
            <option value="">{allEmployees}</option>
            {filteredEmployees.map((row) => <option key={row.employeeId} value={row.employeeId}>{employeeLabel(row)}</option>)}
          </select>
        </div>
        {(rows.length >= 10 || query) && <div className="w-44 space-y-1">
          <label htmlFor={`${id}-search`} className="sr-only">Tìm nhân viên</label>
          <input id={`${id}-search`} type="search" placeholder="Tìm theo tên hoặc mã" value={search} disabled={loading || !result.success}
            onChange={(event) => setSearch(event.target.value)}
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-60" />
        </div>}
      </div>
    </DashboardFilterBar>

    {loading ? <div role="status" className="flex min-h-48 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white text-sm text-zinc-500">
      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Đang tải số liệu hiệu suất…
    </div> : !result.success ? <WidgetErrorState message={result.error} /> : <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-7" aria-label="Chỉ số hiệu suất">
        {metrics.map(({ key, name, scheme }) => <MetricCardWidget key={key}
          widget={{ title: name, displayConfig: { valueField: "value", format: "number", colorScheme: scheme } }}
          result={{ widgetId: key, success: true, data: [{ value: aggregate[key] }] }} />)}
      </div>
      {missingTiming > 0 && <p className="text-xs text-zinc-500">
        {number.format(missingTiming)} việc đã hoàn thành thiếu hạn chót hoặc thời điểm hoàn thành, chỉ được tính vào tổng hoàn thành.
      </p>}
      <CartesianChartWidget
        widget={{ type: "bar_chart", title: selected ? `Hiệu suất của ${employeeLabel(selected)}` : "So sánh hiệu suất theo nhân viên",
          description: aggregate.total === 0 ? "Không có công việc trong kỳ đã chọn."
            : selected ? "Số việc đang quá hạn nằm trong số việc chưa hoàn thành." : undefined,
          displayConfig: { categoryField: "employeeId", series: seriesKeys.map((key) => ({ key, name: labels[key] })) } }}
        result={{ widgetId: "employee-performance", success: true, data: aggregate.total > 0 ? chartRows : [],
          categoryLabels: Object.fromEntries(chartRows.map((row) => [row.employeeId, employeeLabel(row)])) }}
        minimumCategoryWidth={105} seriesColors={seriesKeys.map((key) => chartColors[key])}
        actions={selected ? <button type="button" className={buttonClass} onClick={() => chooseEmployee("")}>Xem tất cả nhân viên</button>
          : rows.length > 10 && <label className="flex items-center gap-2 text-xs text-zinc-500">Phạm vi biểu đồ
            <select value={chartRange} onChange={(event) => setChartRange(event.target.value === "all" ? "all" : "top")} className={buttonClass}>
              <option value="top">Top 10 theo tổng việc</option><option value="all">{allEmployees}</option>
            </select>
          </label>}
      />
      <EmployeePerformanceTable rows={rows} employeeId={selected?.employeeId ?? ""} onSelect={chooseEmployee} />
    </>}
  </div>;
}
