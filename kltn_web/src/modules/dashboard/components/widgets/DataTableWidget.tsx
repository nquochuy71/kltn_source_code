"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight, Columns3, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { NumberedPagination } from "@/components/ui/numbered-pagination";
import { getDashboardDetailsAction, getDashboardTableAction } from "../../dashboard-actions";
import { dashboardDetailHref, type DetailSelection } from "../../detail-links";
import { DashboardFilterBar } from "../DashboardFilterBar";
import type { DashboardFilterValues } from "../../table-capabilities";
import type { DashboardTableSort } from "../../table-service";
import type { TableColumnConfig, TableWidgetConfig, WidgetDataResult } from "../../types";
import { WidgetErrorState } from "./WidgetErrorState";

const STATUS_BADGES: Record<string, string> = {
  TODO: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  IN_PROGRESS: "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300",
  REVIEW: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  DONE: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  ACTIVE: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  PAID: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  OVERDUE: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
  CANCELLED: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
};

function formatCellValue(val: unknown, format?: string) {
  if (val === null || val === undefined) return "—";

  if (format === "currency") {
    const num = Number(val);
    return isNaN(num)
      ? String(val)
      : new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(num);
  }

  if (format === "date") {
    try {
      const d = new Date(String(val));
      return isNaN(d.getTime()) ? String(val) : d.toLocaleDateString("vi-VN");
    } catch {
      return String(val);
    }
  }

  if (format === "badge") {
    const str = String(val);
    const cls = STATUS_BADGES[str] || "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
    return (
      <span className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${cls}`}>
        {str}
      </span>
    );
  }

  return String(val);
}

interface Props {
  widget: TableWidgetConfig;
  result?: WidgetDataResult;
  slug?: string;
  globalFilters?: DashboardFilterValues;
  detailSelection?: DetailSelection;
}

export function DataTableWidget({ widget, result: initialResult, slug, globalFilters = {}, detailSelection }: Props) {
  const [result, setResult] = useState(initialResult);
  const [filters, setFilters] = useState<DashboardFilterValues>(initialResult?.filterValues ?? {});
  const [selectedColumns, setSelectedColumns] = useState(() => (initialResult?.columns ?? widget.displayConfig.columns.filter((column) => !column.hidden)).map((column) => column.key));
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const exportController = useRef<AbortController | null>(null);
  useEffect(() => () => { exportController.current?.abort(); }, []);
  const pagination = result?.pagination;
  const sorting = result?.sorting;
  const appliedSort: DashboardTableSort | undefined = sorting?.field ? { field: sorting.field, direction: sorting.direction } : undefined;
  const busy = loading || exporting;
  async function loadPage(page: number, nextFilters = result?.filterValues ?? {}, pageSize = pagination?.pageSize ?? 10, sort = appliedSort) {
    if (!slug) return;
    const version = ++requestId.current;
    setLoading(true); setError(null);
    try {
      const request = { page, pageSize, filters: nextFilters, sort, ...(widget.displayConfig.columnPicker ? { columns: selectedColumns } : {}) };
      const detail = detailSelection ? await getDashboardDetailsAction(slug, widget.id, request, globalFilters, detailSelection) : null;
      const response = detail ? detail.success ? { success: true as const, data: detail.data.result } : detail : await getDashboardTableAction(slug, widget.id, request, globalFilters);
      if (version !== requestId.current) return;
      if (!response.success) { setError(response.error); return; }
      setResult(response.data); setFilters(response.data.filterValues ?? {});
      if (response.data.columns) setSelectedColumns(response.data.columns.map((column) => column.key));
    } catch { if (version === requestId.current) setError("Không thể tải bảng dữ liệu. Vui lòng thử lại."); }
    finally { if (version === requestId.current) setLoading(false); }
  }
  async function exportFile(format: "xlsx" | "pdf") {
    if (!slug || busy) return;
    const controller = new AbortController();
    exportController.current = controller;
    setExporting(true); setError(null);
    try {
      const response = await fetch(`/api/dashboards/${encodeURIComponent(slug)}/tables/${encodeURIComponent(widget.id)}/export`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ filters: result?.filterValues ?? {}, globalFilters, sort: appliedSort, format, ...(widget.displayConfig.columnPicker ? { columns: selectedColumns } : {}) }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(typeof failure?.message === "string" ? failure.message : "Không thể xuất tệp.");
      }
      if (!response.headers.get("Content-Type")?.includes(format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")) {
        throw new Error("Không thể tải tệp. Hãy tải lại trang và thử lại.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = `${widget.title.replace(/[\\/:*?"<>|]/g, " ") || "Dashboard"}.${format}`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không thể xuất tệp.");
    } finally { setExporting(false); }
  }
  const rows = useMemo(() => {
    if (!result?.success || !Array.isArray(result.data)) return [];
    return result.data as Array<Record<string, unknown>>;
  }, [result]);

  const columns: TableColumnConfig[] = useMemo(() => {
    return selectedColumns.flatMap((key) => { const column = widget.displayConfig.columns.find((item) => item.key === key); return column ? [column] : []; });
  }, [widget.displayConfig.columns, selectedColumns]);

  function moveColumn(key: string, direction: number) {
    setSelectedColumns((current) => { const next = [...current]; const index = next.indexOf(key); const target = index + direction;
      if (index < 0 || target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]]; return next;
    });
  }

  function getRowHref(index: number) {
    const direct = result?.rowLinks?.[index];
    if (direct) return direct;
    const target = result?.rowTargets?.[index];
    if (!slug || !target) return undefined;
    if (target.category !== undefined && !detailSelection) {
      return dashboardDetailHref(slug, widget.id, globalFilters, { category: target.category, tableFilters: result?.filterValues });
    }
    return dashboardDetailHref(slug, widget.id, globalFilters, detailSelection, {
      key: target.key,
      fromDetails: Boolean(detailSelection),
      table: {
        filters: result?.filterValues, page: pagination?.page, pageSize: pagination?.pageSize, sort: appliedSort,
        ...(widget.displayConfig.columnPicker ? { columns: selectedColumns } : {}),
      },
    });
  }

  return (
    <div aria-busy={busy} className="flex h-full min-w-0 flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-start justify-between gap-3">
        <div>
        <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {widget.title}
        </h4>
        {widget.description && (
          <p className="mt-0.5 text-xs text-zinc-500 line-clamp-1">{widget.description}</p>
        )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span role="status" className="inline-flex min-h-5 items-center gap-1.5 text-xs text-zinc-500">
            {busy && <><Loader2 className="h-3.5 w-3.5 animate-spin" />{exporting ? "Đang xuất…" : "Đang tải…"}</>}
          </span>
          {widget.displayConfig.columnPicker && <details className="relative"><summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 text-xs dark:border-zinc-800"><Columns3 className="h-3.5 w-3.5" />Cột</summary><div className="absolute right-0 z-20 mt-2 max-h-80 w-72 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
            {[...selectedColumns, ...widget.displayConfig.columns.map((column) => column.key).filter((key) => !selectedColumns.includes(key))].map((key) => { const column = widget.displayConfig.columns.find((item) => item.key === key)!; const index = selectedColumns.indexOf(key); return <div key={key} className="flex items-center gap-2 px-2 py-1.5 text-xs"><label className="flex min-w-0 flex-1 items-center gap-2"><input type="checkbox" checked={index >= 0} disabled={busy || index >= 0 && selectedColumns.length === 1} onChange={() => setSelectedColumns((current) => index >= 0 ? current.filter((item) => item !== key) : [...current, key])} className="accent-brand-500" />{column.header}</label><button type="button" aria-label={`Đưa ${column.header} lên`} disabled={busy || index <= 0} onClick={() => moveColumn(key, -1)} className="disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button><button type="button" aria-label={`Đưa ${column.header} xuống`} disabled={busy || index < 0 || index >= selectedColumns.length - 1} onClick={() => moveColumn(key, 1)} className="disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button></div>; })}
          </div></details>}
          {slug && widget.displayConfig.exportExcel && <button type="button" disabled={busy || !result?.success} onClick={() => void exportFile("xlsx")} title="Xuất toàn bộ kết quả đã lọc ra Excel" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 text-xs font-medium text-brand-600 hover:bg-brand-50 disabled:opacity-50 dark:border-zinc-800 dark:text-brand-400 dark:hover:bg-brand-950/40"><FileSpreadsheet className="h-3.5 w-3.5" />Excel</button>}
          {slug && widget.displayConfig.exportPdf && <button type="button" disabled={busy || !result?.success} onClick={() => void exportFile("pdf")} title="Xuất toàn bộ kết quả đã lọc ra PDF" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 text-xs font-medium text-brand-600 hover:bg-brand-50 disabled:opacity-50 dark:border-zinc-800 dark:text-brand-400 dark:hover:bg-brand-950/40"><FileText className="h-3.5 w-3.5" />PDF</button>}
        </div>
      </div>

      {slug && <DashboardFilterBar id={`table-${widget.id}`} definitions={result?.filters ?? []} values={filters} disabled={busy}
        onChange={(key, value) => setFilters((previous) => ({ ...previous, [key]: value }))}
        onApply={() => void loadPage(1, filters)} onReset={() => { setFilters({}); void loadPage(1, {}); }} />}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {result && !result.success ? (
        <WidgetErrorState message={result.error} />
      ) : rows.length === 0 ? (
        <div className="flex h-40 items-center justify-center text-xs text-zinc-400">
          Không có dữ liệu hiển thị
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-100 dark:border-zinc-900">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50/80 dark:bg-zinc-900/50 border-b border-zinc-100 dark:border-zinc-800">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={sorting?.field === col.key ? sorting.direction === "asc" ? "ascending" : "descending" : undefined}
                    className={`py-2 px-3 font-semibold text-zinc-600 dark:text-zinc-400 ${
                      col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left"
                    }`}
                  >
                    {sorting?.fields.includes(col.key) ? <button type="button" disabled={busy} className="inline-flex items-center gap-1.5 hover:text-brand-600 disabled:opacity-50" onClick={() => void loadPage(1, result?.filterValues ?? {}, pagination?.pageSize ?? 10, { field: col.key, direction: sorting.field === col.key && sorting.direction === "asc" ? "desc" : "asc" })}>
                      {col.header}{sorting.field === col.key ? sorting.direction === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <ArrowUpDown className="h-3 w-3" />}
                    </button> : col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {rows.map((row, idx) => {
                const href = getRowHref(idx);
                return <tr key={result?.rowTargets?.[idx]?.key ?? idx} className={`relative transition ${href ? "hover:bg-brand-50 focus-within:bg-brand-50" : "hover:bg-zinc-50/60 dark:hover:bg-zinc-900/40"}`}>
                  {columns.map((col, columnIndex) => (
                    <td
                      key={col.key}
                      className={`py-2.5 px-3 text-zinc-800 dark:text-zinc-200 ${
                        col.align === "right" ? "text-right font-mono" : col.align === "center" ? "text-center" : "text-left"
                      }`}
                    >
                      {columnIndex === 0 && href ? (
                        <Link href={href} prefetch={false} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-brand-500">
                          <span className="sr-only">Xem chi tiết </span>{formatCellValue(row[col.key], col.format)}<ArrowUpRight size={12} aria-hidden="true" className="shrink-0" />
                        </Link>
                      ) : formatCellValue(row[col.key], col.format)}
                    </td>
                  ))}
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      )}
      {slug && pagination && <div className="mt-auto grid items-center gap-3 border-t border-zinc-100 pt-3 sm:grid-cols-[1fr_auto_1fr] dark:border-zinc-800">
        <span className="text-center text-xs text-zinc-500 sm:text-left">Tổng cộng {pagination.total} bản ghi</span>
        <NumberedPagination page={pagination.page} totalPages={pagination.totalPages} disabled={busy} onChange={(page) => void loadPage(page)} />
        <label className="flex items-center justify-center gap-2 text-xs text-zinc-500 sm:justify-end">Số dòng
          <select aria-label="Số dòng mỗi trang" value={pagination.pageSize} disabled={busy} onChange={(event) => void loadPage(1, result?.filterValues ?? {}, Number(event.target.value))} className="h-8 rounded-md border border-zinc-200 bg-transparent px-2 text-xs dark:border-zinc-800">
            {[...new Set([10, 25, 50, 100, pagination.pageSize])].sort((a, b) => a - b).map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>}
    </div>
  );
}
