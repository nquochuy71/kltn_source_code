"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Layers,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { getDashboardDataAction } from "../dashboard-actions";
import type { DashboardDataPayload, WidgetConfig } from "../types";
import type { DashboardFilterValues } from "../table-capabilities";
import { DashboardFilterBar } from "./DashboardFilterBar";
import { MetricCardWidget } from "./widgets/MetricCardWidget";
import { BarChartWidget } from "./widgets/BarChartWidget";
import { DonutChartWidget } from "./widgets/DonutChartWidget";
import { DataTableWidget } from "./widgets/DataTableWidget";
import { CartesianChartWidget } from "./widgets/CartesianChartWidget";
import { dashboardDetailHref } from "../detail-links";
import { getDashboardPeriodFilter } from "../period-options";
import { EmployeePerformanceDashboard } from "./EmployeePerformanceDashboard";

interface Props {
  initialPayload: DashboardDataPayload;
  initialPeriod: string;
}

function getColSpanClass(cols: number): string {
  switch (cols) {
    case 12:
      return "col-span-12";
    case 8:
      return "col-span-12 lg:col-span-8";
    case 6:
      return "col-span-12 lg:col-span-6";
    case 4:
      return "col-span-12 sm:col-span-6 lg:col-span-4";
    case 3:
      return "col-span-12 sm:col-span-6 lg:col-span-3";
    default:
      return "col-span-12 lg:col-span-6";
  }
}

export function DynamicDashboardRenderer({ initialPayload, initialPeriod }: Props) {
  const [dashboard] = useState(initialPayload.dashboard);
  const [results, setResults] = useState(initialPayload.results);
  const [employeePerformance, setEmployeePerformance] = useState(initialPayload.employeePerformance);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const initialFilters: DashboardFilterValues = Object.fromEntries((dashboard.filters ?? []).flatMap((filter) => {
    const value = filter.type === "period" ? initialPeriod : filter.default;
    return value === undefined ? [] : [[filter.key, value]];
  }));
  const [filterValues, setFilterValues] = useState(initialFilters);
  const [appliedFilters, setAppliedFilters] = useState(initialFilters);
  const [revision, setRevision] = useState(0);
  const requestId = useRef(0);

  async function handleRefresh(values = appliedFilters) {
    const version = ++requestId.current;
    setIsRefreshing(true);
    try {
      const res = await getDashboardDataAction(dashboard.slug, values);
      if (version !== requestId.current) return;
      if (res.success) {
        setResults(res.data.results);
        setEmployeePerformance(res.data.employeePerformance);
        setAppliedFilters(values);
        setRevision((previous) => previous + 1);
        if (res.data.employeePerformance?.success !== false) toast.success("Đã làm mới số liệu Dashboard.");
      } else {
        if (employeePerformance) setEmployeePerformance({ success: false, error: res.error });
        else toast.error(res.error);
      }
    } catch {
      if (version === requestId.current) {
        if (employeePerformance) setEmployeePerformance({ success: false, error: "Lỗi khi tải lại dữ liệu." });
        else toast.error("Lỗi khi tải lại dữ liệu.");
      }
    } finally {
      if (version === requestId.current) setIsRefreshing(false);
    }
  }

  function renderWidget(widget: WidgetConfig) {
    const result = results[widget.id];
    const detailHref = widget.displayConfig.drillDown ? dashboardDetailHref(dashboard.slug, widget.id, appliedFilters) : undefined;
    const pointHref = (category?: string, seriesKey?: string) => {
      if (!widget.displayConfig.drillDown) return undefined;
      if (category === undefined) return dashboardDetailHref(dashboard.slug, widget.id, appliedFilters, { seriesKey });
      if (!result?.categoryDetails || !result.categoryValues || !Object.hasOwn(result.categoryValues, category)) return undefined;
      return dashboardDetailHref(dashboard.slug, widget.id, appliedFilters, { category: result.categoryValues[category], seriesKey });
    };

    switch (widget.type) {
      case "metric":
        return <MetricCardWidget widget={widget} result={result} detailHref={detailHref} />;
      case "bar_chart":
        return <BarChartWidget widget={widget} result={result} detailHref={detailHref} pointHref={pointHref} />;
      case "line_chart":
      case "area_chart":
      case "stacked_bar":
        return <CartesianChartWidget widget={widget} result={result} detailHref={detailHref} pointHref={pointHref} />;
      case "donut_chart":
        return <DonutChartWidget widget={widget} result={result} detailHref={detailHref} pointHref={pointHref} />;
      case "table":
        return <DataTableWidget key={`${widget.id}-${revision}`} widget={widget} result={result} slug={dashboard.slug} globalFilters={appliedFilters} />;
      default:
        return (
          <div className="rounded-lg border border-zinc-200 bg-white p-5 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
            Widget chưa được hỗ trợ.
          </div>
        );
    }
  }

  return (
    <div className="space-y-6">
      {/* Dashboard Top Header */}
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Link
            href="/dashboards"
            className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Quay lại danh sách
          </Link>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium uppercase text-zinc-400">
              Phân hệ: {dashboard.domain}
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            {dashboard.title}
          </h1>
          {dashboard.description && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-3xl">
              {dashboard.description}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Refresh button */}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-brand-600" : ""}`} />
            Làm mới
          </button>

          {/* AI assistant prompt shortcut */}
          {!employeePerformance && <Link
            href={`/assistant?dashboard=${encodeURIComponent(dashboard.slug)}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100 dark:bg-brand-950/40 dark:text-brand-300 dark:hover:bg-brand-900/60"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Sửa bằng AI
          </Link>}
        </div>
      </header>

      {employeePerformance ? <EmployeePerformanceDashboard result={employeePerformance} loading={isRefreshing}
        periodFilter={getDashboardPeriodFilter(dashboard.filters)} filters={filterValues}
        onPeriodChange={(key, value) => setFilterValues((previous) => ({ ...previous, [key]: value }))}
        onApply={() => void handleRefresh(filterValues)}
        onReset={() => { setFilterValues(initialFilters); void handleRefresh(initialFilters); }} /> : <>
      <DashboardFilterBar id={`dashboard-${dashboard.id}`} definitions={dashboard.filters ?? []} values={filterValues} disabled={isRefreshing}
        onChange={(key, value) => setFilterValues((previous) => ({ ...previous, [key]: value }))}
        onApply={() => void handleRefresh(filterValues)}
        onReset={() => { setFilterValues(initialFilters); void handleRefresh(initialFilters); }} />

      {/* Dynamic 12-column Grid */}
      <div className="grid grid-cols-12 gap-4 md:gap-5">
        {dashboard.widgets.map((widget, idx) => {
          const rawGrid: Partial<WidgetConfig["gridSpan"]> =
            widget.gridSpan && typeof widget.gridSpan === "object" ? widget.gridSpan : {};
          const cols = Number(
            rawGrid.cols ??
            (widget as unknown as { cols?: number }).cols ??
            (widget.type === "table" ? 12 : 6),
          ) || 6;
          const colClass = getColSpanClass(cols);
          const widgetId = widget.id || `widget_${idx + 1}`;

          return (
            <div key={widgetId} className={colClass}>
              {renderWidget({ ...widget, id: widgetId })}
            </div>
          );
        })}
      </div>

      {/* Footer info */}
      <div className="flex items-center justify-between border-t border-zinc-100 py-3 text-xs text-zinc-400 dark:border-zinc-800/80">
        <span className="inline-flex items-center gap-1">
          <Layers className="h-3.5 w-3.5 text-zinc-400" />
          Bảng điều khiển tự sinh ({dashboard.widgets.length} widget)
        </span>
        <span>
          Cập nhật: {new Date(dashboard.updatedAt).toLocaleString("vi-VN")}
        </span>
      </div>
      </>}
    </div>
  );
}
