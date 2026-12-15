import { ValidationError } from "@/lib/errors";
import { executeReadQueryPlan, type ReadQueryPlan } from "@/modules/ai/query-plan";
import { getAiReadResultFields } from "@/modules/ai/resource-registry";
import { buildSampleQueryPlanArguments, validateQueryPlanTemplate } from "@/modules/ai/query-plan-template";
import type { AiAccessContext } from "@/modules/ai/permissions";
import { CATEGORY_FILTERS } from "./detail-links";
import { materializeDashboardQueryPlan, MAX_UNPAGED_TABLE_ROWS } from "./table-service";
import type { ChartWidgetConfig, MetricWidgetConfig, WidgetDataResult } from "./types";

export function chartSources(widget: ChartWidgetConfig) {
  return widget.displayConfig.series.map((series) => ({
    ...series, queryPlan: series.queryPlan ?? widget.queryPlan,
    parametersSchema: series.queryPlan ? series.parametersSchema : widget.parametersSchema,
    valueField: series.valueField ?? (series.queryPlan?.aggregate ? "value" : series.key),
  }));
}

function temporalField(plan: ReadQueryPlan): { field: "period" | "date"; value: string } {
  if ("period" in plan && typeof plan.period === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(plan.period)) return { field: "period", value: plan.period };
  if ("date" in plan && typeof plan.date === "string") {
    if (plan.resource === "attendance" && !plan.attendanceStatus && !plan.workMode) throw new ValidationError("So sánh chấm công cần chọn trạng thái hoặc hình thức chấm công để thống kê theo ngày.");
    return { field: "date", value: plan.date };
  }
  throw new ValidationError("So sánh/xu hướng cần chọn kỳ YYYY-MM hoặc ngày YYYY-MM-DD được nguồn dữ liệu hỗ trợ.");
}

export function validateAnalyticalWidget(widget: ChartWidgetConfig | MetricWidgetConfig, domain: string): void {
  if (widget.type === "metric") {
    if (!widget.displayConfig.comparison && !widget.displayConfig.trend) return;
    if (widget.queryPlan.aggregate?.operation === "groupBy") throw new ValidationError("Chỉ số so sánh phải là số tổng hợp, không phải danh sách nhóm.");
    const validated = validateQueryPlanTemplate(widget.queryPlan, widget.parametersSchema);
    const args = buildSampleQueryPlanArguments(validated.parameters);
    if (widget.queryPlan.period === "{{period}}") args.period = "2000-01";
    temporalField(materializeDashboardQueryPlan(widget, args));
    return;
  }
  for (const source of chartSources(widget)) {
    if (source.key === widget.displayConfig.categoryField) throw new ValidationError("Mã chuỗi số không được trùng với trường phân loại.");
    const validated = validateQueryPlanTemplate(source.queryPlan, source.parametersSchema);
    if (domain !== "system" && validated.domain !== domain) throw new ValidationError("Chuỗi biểu đồ không thuộc phân hệ Dashboard.");
    const allowed = new Set(source.queryPlan.aggregate?.operation === "groupBy" ? [source.queryPlan.aggregate.field!, "label", "value"] : getAiReadResultFields(source.queryPlan.resource));
    const invalid = [widget.displayConfig.categoryField, source.valueField].filter((field) => !allowed.has(field));
    if (invalid.length) throw new ValidationError(`Widget [${widget.title}] dùng trường không tồn tại: ${invalid.join(", ")}. Các trường đầu ra hợp lệ: ${[...allowed].join(", ")}.`);
  }
}

function scalar(result: Awaited<ReturnType<typeof executeReadQueryPlan>>): number | null {
  const value = result.aggregate && "value" in result.aggregate ? result.aggregate.value : result.total;
  return value === null ? null : Number(value);
}

function shifted(value: string, field: "date" | "period", offset: number, yearly = false): string {
  const [year, month, day = 1] = value.split("-").map(Number);
  if (field === "period") return new Date(Date.UTC(year, month - 1 - offset * (yearly ? 12 : 1), 1)).toISOString().slice(0, 7);
  if (yearly) {
    const targetYear = year - offset;
    const lastDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
    return new Date(Date.UTC(targetYear, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10);
  }
  return new Date(Date.UTC(year, month - 1, day - offset)).toISOString().slice(0, 10);
}

export async function executeMetricWidget(widget: MetricWidgetConfig, filters: Record<string, unknown>, access: AiAccessContext): Promise<WidgetDataResult> {
  const plan = materializeDashboardQueryPlan(widget, filters);
  const current = scalar(await executeReadQueryPlan(plan, access));
  const result: WidgetDataResult = { widgetId: widget.id, success: true, data: [{ value: current }], rowCount: 1 };
  if (!widget.displayConfig.comparison && !widget.displayConfig.trend) return result;
  try {
    const time = temporalField(plan);
    const cache = new Map<string, Promise<number | null>>([[time.value, Promise.resolve(current)]]);
    const read = (value: string) => {
      if (!cache.has(value)) cache.set(value, executeReadQueryPlan({ ...plan, [time.field]: value }, access).then(scalar));
      return cache.get(value)!;
    };
    const comparison = widget.displayConfig.comparison;
    if (comparison) {
      const previousPeriod = shifted(time.value, time.field, 1, comparison.mode === "previous_year");
      const previous = await read(previousPeriod);
      const difference = previous === null || current === null ? null : current - previous;
      result.comparison = { previous, difference, percent: difference === null || previous === null ? null : previous === 0 ? difference === 0 ? 0 : null : difference / Math.abs(previous) * 100,
        label: previousPeriod, favorable: comparison.favorable };
    }
    if (widget.displayConfig.trend) {
      result.trend = [];
      for (let index = widget.displayConfig.trend.points - 1; index >= 0; index--) {
        const label = shifted(time.value, time.field, index);
        result.trend.push({ label, value: await read(label) });
      }
    }
  } catch (error) { delete result.trend; result.analysisError = error instanceof Error ? error.message : "Không thể tải dữ liệu so sánh."; }
  return result;
}

export async function executeChartWidget(widget: ChartWidgetConfig, filters: Record<string, unknown>, access: AiAccessContext): Promise<WidgetDataResult> {
  const combined = new Map<string, Record<string, unknown>>();
  const categoryValues: Record<string, string | boolean> = Object.create(null);
  const categoryLabels = new Map<string, string>();
  const ambiguous = new Set<string>();
  let categoryDetails = true;
  for (const source of chartSources(widget)) {
    const plan = materializeDashboardQueryPlan(source, filters);
    let result = await executeReadQueryPlan(plan.aggregate ? plan : { ...plan, offset: 0, limit: 100 }, access);
    const aggregate = result.aggregate;
    const rows: Array<Record<string, unknown>> = aggregate?.operation === "groupBy"
      ? aggregate.groups.map((group) => ({ [aggregate.field]: group.key, label: group.label ?? String(group.key ?? "Chưa xác định"), value: group.value }))
      : [...result.results] as Array<Record<string, unknown>>;
    if (!aggregate) {
      if (result.total > MAX_UNPAGED_TABLE_ROWS) throw new ValidationError("Dữ liệu biểu đồ quá lớn. Hãy thu hẹp bộ lọc hoặc dùng truy vấn tổng hợp.");
      const total = result.total;
      for (let offset = 100; offset < total; offset += 100) {
        result = await executeReadQueryPlan({ ...plan, offset, limit: 100 }, access);
        if (result.total > MAX_UNPAGED_TABLE_ROWS) throw new ValidationError("Dữ liệu biểu đồ quá lớn. Hãy thu hẹp bộ lọc.");
        rows.push(...result.results as Array<Record<string, unknown>>);
      }
      if (rows.length !== total) throw new ValidationError("Dữ liệu vừa thay đổi. Vui lòng làm mới biểu đồ.");
    }
    const categoryField = widget.displayConfig.categoryField;
    const groupField = plan.aggregate?.operation === "groupBy" ? plan.aggregate.field! : categoryField;
    categoryDetails &&= Boolean(CATEGORY_FILTERS[plan.resource]?.[groupField]);
    for (const row of rows) {
      const category = row[categoryField];
      const value = row[source.valueField];
      if (category === null || category === undefined || typeof category === "object" || value === null || value === undefined || !Number.isFinite(Number(value))) continue;
      const key = String(category);
      if (!combined.has(key)) combined.set(key, { [categoryField]: category });
      if (aggregate?.operation === "groupBy" && categoryField === aggregate.field && typeof row.label === "string" && row.label !== key) {
        categoryLabels.set(key, row.label);
      }
      const target = combined.get(key)!;
      target[source.key] = Number(target[source.key] ?? 0) + Number(value);
      const raw = row[groupField];
      if (typeof raw === "string" || typeof raw === "boolean") {
        if (Object.hasOwn(categoryValues, key) && categoryValues[key] !== raw) ambiguous.add(key);
        categoryValues[key] = raw;
      }
    }
  }
  for (const category of ambiguous) delete categoryValues[category];
  if (widget.type === "donut_chart" && [...combined.values()].some((row) => Number(row[widget.displayConfig.series[0].key]) < 0)) throw new ValidationError("Biểu đồ tròn không thể biểu diễn giá trị âm. Hãy dùng biểu đồ cột hoặc đường.");
  // Keep prototype-free lookups internal; React Server Components require plain object props.
  return {
    widgetId: widget.id,
    success: true,
    data: [...combined.values()],
    rowCount: combined.size,
    categoryDetails,
    categoryValues: { ...categoryValues },
    ...(categoryLabels.size ? { categoryLabels: Object.fromEntries(categoryLabels) } : {}),
  };
}
