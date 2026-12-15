"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { CHART_COLORS, type ChartDetails } from "./CartesianChartWidget";
import type { DonutChartWidgetConfig, WidgetDataResult } from "../../types";
import { buildAggregatedChartData, getChartCategoryLabel } from "./chart-data";
import { WidgetErrorState } from "./WidgetErrorState";

const DONUT_COLORS = CHART_COLORS;

interface Props {
  widget: DonutChartWidgetConfig;
  result?: WidgetDataResult;
}

export function DonutChartWidget({ widget, result, detailHref, pointHref }: Props & ChartDetails) {
  const chartData = useMemo(() => {
    return buildAggregatedChartData(result, widget.displayConfig).map((item, index) => ({
      ...item,
      label: getChartCategoryLabel(result, item.category),
      color: DONUT_COLORS[index % DONUT_COLORS.length],
    }));
  }, [result, widget.displayConfig]);

  const total = useMemo(() => {
    return chartData.reduce((sum, item) => sum + item.value, 0);
  }, [chartData]);

  // Donut SVG parameters
  const size = 180;
  const strokeWidth = 26;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  // Tính stroke-dasharray & stroke-dashoffset cho từng lát cắt
  const slices = useMemo(() => {
    if (total <= 0) return [];
    let accumulatedOffset = 0;

    return chartData.map((item) => {
      const percentage = (item.value / total) * 100;
      const strokeLength = (item.value / total) * circumference;
      const strokeDasharray = `${strokeLength} ${circumference - strokeLength}`;
      const strokeDashoffset = -accumulatedOffset;

      accumulatedOffset += strokeLength;

      return {
        ...item,
        percentage,
        strokeDasharray,
        strokeDashoffset,
      };
    });
  }, [chartData, circumference, total]);

  return (
    <div className="flex h-full flex-col justify-between rounded-lg border border-zinc-200 bg-white p-5  dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mb-2 flex items-start justify-between gap-3"><div>
        <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {widget.title}
        </h4>
        {widget.description && (
          <p className="mt-0.5 text-xs text-zinc-500 line-clamp-1">{widget.description}</p>
        )}
      </div>{detailHref && <Link href={detailHref} aria-label={`Xem dữ liệu ${widget.title}`} className="text-brand-600"><ArrowUpRight className="h-4 w-4" /></Link>}</div>

      {result && !result.success ? (
        <WidgetErrorState message={result.error} className="h-48" />
      ) : chartData.length === 0 || total === 0 ? (
        <div className="flex h-48 items-center justify-center text-xs text-zinc-400">
          Không có dữ liệu hiển thị
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-4 sm:flex-row sm:justify-around py-2">
          {/* Donut circle */}
          <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              className="-rotate-90 transform"
            >
              {slices.map((slice, i) => (
                <a key={i} href={pointHref?.(slice.category, widget.displayConfig.series[0].key)}><circle
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="transparent"
                  stroke={slice.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={slice.strokeDasharray}
                  strokeDashoffset={slice.strokeDashoffset}
                  strokeLinecap="butt"
                  className="transition-all duration-300 hover:opacity-80"
                ><title>{slice.label}: {slice.value}</title></circle></a>
              ))}
            </svg>

            {/* Total in center hole */}
            <div className="absolute flex flex-col items-center justify-center text-center pointer-events-none">
              <span className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                {new Intl.NumberFormat("vi-VN").format(total)}
              </span>
              <span className="text-[10px] text-zinc-400 uppercase tracking-wider font-medium">
                Tổng cộng
              </span>
            </div>
          </div>

          {/* Legend */}
          <div className="flex flex-col gap-2 max-w-[180px]">
            {slices.map((slice, i) => (
              <div key={i} className="flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-1.5 truncate">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="truncate text-zinc-600 dark:text-zinc-400 font-medium" title={slice.label}>
                    {pointHref?.(slice.category, widget.displayConfig.series[0].key) ? <Link href={pointHref(slice.category, widget.displayConfig.series[0].key)!}>{slice.label}</Link> : slice.label}
                  </span>
                </div>
                <span className="font-semibold text-zinc-900 dark:text-zinc-200 shrink-0 font-mono">
                  {slice.percentage.toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
