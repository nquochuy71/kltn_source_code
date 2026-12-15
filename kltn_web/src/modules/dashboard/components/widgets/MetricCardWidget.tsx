"use client";

import { useMemo } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, TrendingDown, TrendingUp, Minus } from "lucide-react";
import type { MetricWidgetConfig, WidgetDataResult } from "../../types";

const SCHEME_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  emerald: {
    bg: "bg-emerald-50 dark:bg-emerald-950/30",
    text: "text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-200 dark:border-emerald-800/60",
  },
  rose: {
    bg: "bg-rose-50 dark:bg-rose-950/30",
    text: "text-rose-700 dark:text-rose-300",
    border: "border-rose-200 dark:border-rose-800/60",
  },
  amber: {
    bg: "bg-amber-50 dark:bg-amber-950/30",
    text: "text-amber-700 dark:text-amber-300",
    border: "border-amber-200 dark:border-amber-800/60",
  },
  indigo: {
    bg: "bg-indigo-50 dark:bg-indigo-950/30",
    text: "text-indigo-700 dark:text-indigo-300",
    border: "border-indigo-200 dark:border-indigo-800/60",
  },
  brand: {
    bg: "bg-brand-50 dark:bg-brand-950/30",
    text: "text-brand-700 dark:text-brand-300",
    border: "border-brand-200 dark:border-brand-800/60",
  },
};

function formatValue(value: unknown, format?: string): string {
  if (value === null || value === undefined) return "—";
  const num = Number(value);
  if (isNaN(num)) return String(value);

  if (format === "currency") {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(num);
  }
  if (format === "percentage") {
    return `${num.toFixed(1)}%`;
  }
  return new Intl.NumberFormat("vi-VN").format(num);
}

interface Props {
  widget: MetricWidgetConfig | Pick<MetricWidgetConfig, "title" | "description" | "displayConfig">;
  result?: WidgetDataResult;
  detailHref?: string;
}

export function MetricCardWidget({ widget, result, detailHref }: Props) {
  const display = widget.displayConfig || {};
  const scheme = SCHEME_STYLES[display.colorScheme || "brand"] || SCHEME_STYLES.brand;
  const valueField = widget.displayConfig?.valueField;
  const format = widget.displayConfig?.format;
  const comparison = result?.comparison;
  const difference = comparison?.difference;
  const improved = difference === null || difference === undefined || comparison?.favorable === "neutral" ? null : comparison?.favorable === "increase" ? difference > 0 : difference < 0;
  const comparisonClass = difference === 0 || improved === null ? "text-zinc-500" : improved ? "text-emerald-600" : "text-rose-600";
  const trend = result?.trend;
  const trendValues = trend?.map((point) => point.value).filter((value): value is number => value !== null) ?? [];
  const min = Math.min(...trendValues), max = Math.max(...trendValues);
  const trendPath = trend?.map((point, index) => {
    if (point.value === null) return "";
    const x = 4 + index / Math.max(1, trend.length - 1) * 192;
    const y = max === min ? 24 : 44 - (point.value - min) / (max - min) * 40;
    const command = index > 0 && trend[index - 1].value !== null ? "L" : "M";
    return `${command}${x},${y}`;
  }).join(" ");

  const displayVal = useMemo(() => {
    if (!result?.success || !result.data) return "—";
    const rows = Array.isArray(result.data) ? result.data : [result.data];
    const firstRow = rows[0] as Record<string, unknown> | undefined;
    if (!firstRow) return "0";

    const field = valueField || Object.keys(firstRow)[0];
    return formatValue(firstRow[field], format);
  }, [result, valueField, format]);

  return (
    <div className="flex h-full flex-col justify-between rounded-lg border border-zinc-200 bg-white p-5  transition-all hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            {widget.title}
          </p>
          {widget.description && (
            <p className="mt-1 text-xs text-zinc-400 dark:text-zinc-500 line-clamp-1">
              {widget.description}
            </p>
          )}
        </div>
        <div
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${scheme.bg} ${scheme.border} ${scheme.text}`}
        >
          <TrendingUp className="h-4 w-4" />
        </div>
      </div>

      <div className="mt-4 flex items-baseline justify-between">
        {result && !result.success ? (
          <div role="alert" className="flex max-w-[75%] items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{result.error ?? "Không thể tải dữ liệu widget."}</span>
          </div>
        ) : (
          <h3 className={`text-2xl font-bold tracking-tight ${scheme.text} sm:text-3xl`}>
            {detailHref ? <Link href={detailHref} className="hover:underline">{displayVal}</Link> : displayVal}
          </h3>
        )}
        {detailHref && <Link href={detailHref} className="inline-flex items-center text-xs font-medium text-brand-600">Xem dữ liệu<ArrowUpRight className="ml-0.5 h-3.5 w-3.5" /></Link>}
      </div>
      {comparison && <div className={`mt-3 flex items-center gap-1.5 text-xs ${comparisonClass}`}>
        {difference === null ? null : difference === 0 ? <Minus className="h-3.5 w-3.5" /> : difference! > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
        <span>{comparison.percent !== null ? `${comparison.percent > 0 ? "+" : ""}${comparison.percent.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%` : difference !== null && difference !== undefined ? `${difference > 0 ? "+" : ""}${formatValue(difference, format)}` : "Chưa có dữ liệu"} so với {comparison.label}{comparison.previous === 0 && comparison.percent === null ? " (kỳ trước: 0)" : ""}</span>
      </div>}
      {trend && trendValues.length > 0 && <svg viewBox="0 0 200 48" role="img" aria-label={`Xu hướng ${trend.length} kỳ`} className={`mt-3 h-12 w-full ${scheme.text}`}><title>{trend.map((point) => `${point.label}: ${formatValue(point.value, format)}`).join("; ")}</title><path d={trendPath} fill="none" stroke="currentColor" strokeWidth={2} /></svg>}
      {result?.analysisError && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-400">{result.analysisError}</p>}
    </div>
  );
}
