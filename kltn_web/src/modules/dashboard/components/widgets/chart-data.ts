import type { WidgetDataResult } from "../../types";

type ChartDisplay = {
  categoryField: string;
  series: Array<{ key: string; name: string }>;
};

export type AggregatedChartPoint = {
  category: string;
  value: number;
};

export type MultiSeriesPoint = { category: string; values: Array<number | null> };

export function getChartCategoryLabel(result: WidgetDataResult | undefined, category: string): string {
  const labels = result?.categoryLabels;
  return labels && Object.hasOwn(labels, category) ? labels[category] : category;
}

export function buildMultiSeriesChartData(result: WidgetDataResult | undefined, display: ChartDisplay & { categoryOrder?: "source" | "asc" | "desc" }): MultiSeriesPoint[] {
  if (!result?.success || !Array.isArray(result.data)) return [];
  const grouped = new Map<string, MultiSeriesPoint>();
  for (const row of result.data as Array<Record<string, unknown>>) {
    const category = row[display.categoryField];
    if (category === undefined || category === null || typeof category === "object") continue;
    const key = String(category);
    const values = display.series.map((series) => row[series.key] === undefined || row[series.key] === null || !Number.isFinite(Number(row[series.key])) ? null : Number(row[series.key]));
    if (values.every((value) => value === null)) continue;
    if (!grouped.has(key)) grouped.set(key, { category: key, values: values.map(() => null) });
    const target = grouped.get(key)!;
    values.forEach((value, index) => { if (value !== null) target.values[index] = (target.values[index] ?? 0) + value; });
  }
  const points = [...grouped.values()];
  if (display.categoryOrder && display.categoryOrder !== "source") {
    points.sort((left, right) => getChartCategoryLabel(result, left.category)
      .localeCompare(getChartCategoryLabel(result, right.category), "vi", { numeric: true }) * (display.categoryOrder === "desc" ? -1 : 1));
  }
  return points;
}

export function chartBounds(points: MultiSeriesPoint[], stacked = false): { min: number; max: number } {
  const values = stacked ? points.flatMap((point) => [point.values.reduce<number>((sum, value) => sum + Math.max(0, value ?? 0), 0), point.values.reduce<number>((sum, value) => sum + Math.min(0, value ?? 0), 0)]) : points.flatMap((point) => point.values.filter((value): value is number => value !== null));
  const min = Math.min(0, ...values), max = Math.max(0, ...values);
  return min === max ? { min: 0, max: 1 } : { min, max };
}

/** Groups equal categories and sums the configured numeric series. */
export function buildAggregatedChartData(
  result: WidgetDataResult | undefined,
  display: ChartDisplay,
): AggregatedChartPoint[] {
  if (!result?.success || !Array.isArray(result.data)) return [];

  const values = new Map<string, number>();
  const seriesKey = display.series[0]?.key;
  if (!seriesKey) return [];

  for (const row of result.data as Array<Record<string, unknown>>) {
    const rawCategory = row[display.categoryField];
    if (rawCategory === null || rawCategory === undefined || typeof rawCategory === "object") continue;
    const numericValue = Number(row[seriesKey]);
    if (!Number.isFinite(numericValue)) continue;
    const category = String(rawCategory);
    values.set(category, (values.get(category) ?? 0) + numericValue);
  }

  return [...values.entries()].map(([category, value]) => ({ category, value }));
}
