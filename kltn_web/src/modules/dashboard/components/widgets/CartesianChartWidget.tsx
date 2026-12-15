"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import type { CartesianChartWidgetConfig, WidgetDataResult } from "../../types";
import { buildMultiSeriesChartData, chartBounds, getChartCategoryLabel } from "./chart-data";
import { WidgetErrorState } from "./WidgetErrorState";

export const CHART_COLORS = ["var(--color-brand-500)", "var(--color-blue-500)", "var(--color-amber-500)", "var(--color-violet-500)", "var(--color-rose-500)", "var(--color-cyan-500)"];
export type ChartDetails = { detailHref?: string; pointHref?: (category?: string, seriesKey?: string) => string | undefined };

export function CartesianChartWidget({ widget, result, detailHref, pointHref, actions, minimumCategoryWidth, seriesColors = CHART_COLORS }: {
  widget: Pick<CartesianChartWidgetConfig, "title" | "description" | "type" | "displayConfig">;
  result?: WidgetDataResult;
  actions?: ReactNode;
  minimumCategoryWidth?: number;
  seriesColors?: readonly string[];
} & ChartDetails) {
  const line = widget.type === "line_chart" || widget.type === "area_chart";
  const stacked = widget.type === "stacked_bar";
  const points = buildMultiSeriesChartData(result, { ...widget.displayConfig, categoryOrder: widget.displayConfig.categoryOrder ?? (line ? "asc" : "source") })
    .map((point) => ({ ...point, label: getChartCategoryLabel(result, point.category) }));
  const series = widget.displayConfig.series;
  const { min, max } = chartBounds(points, stacked);
  const height = 250, left = 52, right = 14, top = 14, bottom = 38;
  const width = Math.max(520, (minimumCategoryWidth ?? 0) * points.length + left + right);
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const y = (value: number) => top + (max - value) / (max - min) * plotHeight;
  const slot = plotWidth / Math.max(1, points.length);
  const x = (index: number) => left + slot * (index + 0.5);
  const format = (value: number) => new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  return <section className="flex h-full min-w-0 flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-sm font-semibold">{widget.title}</h4>{widget.description && <p className="mt-1 text-xs text-zinc-500">{widget.description}</p>}</div>{actions}{detailHref && <Link href={detailHref} aria-label={`Xem dữ liệu ${widget.title}`} className="text-brand-600"><ArrowUpRight className="h-4 w-4" /></Link>}</div>
    {result && !result.success ? <WidgetErrorState message={result.error} /> : !points.length ? <div className="flex h-48 items-center justify-center text-xs text-zinc-400">Không có dữ liệu hiển thị</div> : <div className={minimumCategoryWidth ? "overflow-x-auto" : undefined}>
    <svg role="img" aria-label={widget.title} viewBox={`0 0 ${width} ${height}`} style={minimumCategoryWidth ? { minWidth: width } : undefined} className={minimumCategoryWidth ? "h-[250px] w-full" : "h-auto w-full overflow-visible"}>
      {[0, 0.25, 0.5, 0.75, 1].map((fraction) => { const value = min + (max - min) * fraction; return <g key={fraction}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="currentColor" strokeDasharray="4 4" className="text-zinc-100 dark:text-zinc-800" /><text x={left - 7} y={y(value) + 3} textAnchor="end" fontSize={9} className="fill-zinc-500">{format(value)}</text></g>; })}
      <line x1={left} x2={width - right} y1={y(0)} y2={y(0)} stroke="currentColor" className="text-zinc-300 dark:text-zinc-600" />
      {line ? series.map((item, seriesIndex) => {
        const segments: Array<Array<{ x: number; y: number }>> = [];
        let segment: Array<{ x: number; y: number }> = [];
        points.forEach((point, index) => { const value = point.values[seriesIndex]; if (value === null) { if (segment.length) segments.push(segment); segment = []; } else segment.push({ x: x(index), y: y(value) }); });
        if (segment.length) segments.push(segment);
        return <g key={item.key}>{segments.map((part, index) => { const path = part.map((point, pointIndex) => `${pointIndex ? "L" : "M"}${point.x},${point.y}`).join(" "); return <g key={index}>{widget.type === "area_chart" && <path d={`M${part[0].x},${y(0)} ${path.replace(/^M/, "L")} L${part[part.length - 1].x},${y(0)} Z`} fill={seriesColors[seriesIndex]} fillOpacity={0.15} />}<path d={path} fill="none" stroke={seriesColors[seriesIndex]} strokeWidth={2} /></g>; })}
          {points.map((point, index) => point.values[seriesIndex] === null ? null : <a key={point.category} href={pointHref?.(point.category, item.key)}><circle cx={x(index)} cy={y(point.values[seriesIndex]!)} r={3.5} fill={seriesColors[seriesIndex]}><title>{`${point.label} · ${item.name}: ${new Intl.NumberFormat("vi-VN").format(point.values[seriesIndex]!)}`}</title></circle></a>)}
        </g>;
      }) : points.map((point, index) => {
        let positive = 0, negative = 0;
        const barWidth = Math.max(0.5, Math.min(48, slot * 0.75 / (stacked ? 1 : series.length)));
        return <g key={point.category}>{series.map((item, seriesIndex) => {
          const value = point.values[seriesIndex] ?? 0;
          const start = stacked ? value >= 0 ? positive : negative : 0;
          if (stacked) { if (value >= 0) positive += value; else negative += value; }
          const barX = stacked ? x(index) - barWidth / 2 : x(index) - barWidth * series.length / 2 + barWidth * seriesIndex;
          const height = Math.abs(y(start + value) - y(start));
          return <a key={item.key} href={pointHref?.(point.category, item.key)}><rect x={barX} y={Math.min(y(start), y(start + value))} width={barWidth} height={minimumCategoryWidth && height === 0 ? 3 : height} fill={height === 0 ? "transparent" : seriesColors[seriesIndex]} rx={stacked ? 0 : 2}><title>{`${point.label} · ${item.name}: ${new Intl.NumberFormat("vi-VN").format(value)}`}</title></rect></a>;
        })}</g>;
      })}
      {points.map((point, index) => (minimumCategoryWidth || index % Math.max(1, Math.ceil(points.length / 10)) === 0) && <text key={point.category} x={x(index)} y={height - 13} textAnchor="middle" fontSize={9} className="fill-zinc-500"><title>{point.label}</title>{point.label.length > 12 ? `${point.label.slice(0, 11)}…` : point.label}</text>)}
    </svg></div>}
    {points.length > 0 && <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-zinc-500">{series.map((item, index) => <span key={item.key} className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: seriesColors[index] }} />{pointHref?.(undefined, item.key) ? <Link href={pointHref(undefined, item.key)!}>{item.name}</Link> : item.name}</span>)}</div>}
  </section>;
}
