import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertResourcePermission } from "@/lib/access-policy";
import { ForbiddenError, NotFoundError, ValidationError, toUserMessage } from "@/lib/errors";
import type { AiAccessContext } from "../ai/permissions";
import type { AiDomain } from "../ai/schema";
import { executeReadQueryPlan, getQueryPlanDomain } from "../ai/query-plan";
import { getAiReadResultFields } from "../ai/resource-registry";
import {
  buildSampleQueryPlanArguments,
  getQueryPlanParameterReferences,
  materializeReadQueryPlan,
  parseQueryPlanParameters,
  validateQueryPlanTemplate,
} from "../ai/query-plan-template";
import type {
  DashboardConfig,
  DashboardDataPayload,
  DashboardFilter,
  WidgetConfig,
  WidgetDataResult,
} from "./types";
import { DashboardFiltersSchema, DashboardWidgetsSchema } from "./widget-schema";
import { tableFilterDefinitions } from "./table-capabilities";
import { dashboardRuntimeFilters, executeTableWidget, resolveDashboardControls } from "./table-service";
import { chartSources, executeChartWidget, executeMetricWidget, validateAnalyticalWidget } from "./analytical-service";
import { usesEmployeePerformance } from "./employee-performance";
import { loadEmployeePerformance } from "./employee-performance-service";

function requireDashboardManager(access: AiAccessContext, action: "create" | "update" | "delete"): void {
  if (access.role !== "CEO") {
    throw new ForbiddenError("Chỉ Quản trị viên được tạo hoặc sửa bảng điều khiển động.");
  }
  assertResourcePermission(access, "dashboard", action);
}

function slugify(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function normalizeDashboardWidgets(widgets: unknown, mode: "existing" | "new" = "existing"): WidgetConfig[] {
  const parsed = DashboardWidgetsSchema.safeParse(widgets);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? issue.path.join(".") : "widgets";
    throw new ValidationError(
      `Cấu hình Dashboard không đúng hợp đồng tại [${path}]: ${issue?.message ?? "Dữ liệu không hợp lệ."}`,
    );
  }
  return parsed.data.map((widget) => widget.type === "table" ? {
    ...widget,
    displayConfig: {
      ...widget.displayConfig,
      pagination: widget.displayConfig.pagination ?? mode === "existing",
      sorting: widget.displayConfig.sorting ?? false,
      exportExcel: widget.displayConfig.exportExcel ?? false,
      exportPdf: widget.displayConfig.exportPdf ?? false,
      columnPicker: widget.displayConfig.columnPicker ?? false,
      filters: widget.displayConfig.filters ?? (mode === "existing" ? tableFilterDefinitions(widget).map((control) => control.key as NonNullable<typeof widget.displayConfig.filters>[number]) : []),
    },
  } : widget);
}

/** Missing options during an update preserve the existing table; false/[] explicitly remove features. */
export function preserveDashboardWidgetOptions(next: WidgetConfig[], previous: WidgetConfig[]): WidgetConfig[] {
  return next.map((widget) => {
    const current = previous.find((item) => item.id === widget.id);
    if (current?.type !== widget.type) return widget;
    const nextWidget = structuredClone(widget);
    const displayConfig = nextWidget.displayConfig as unknown as Record<string, unknown>;
    const oldConfig = current.displayConfig as unknown as Record<string, unknown>;
    const keys = widget.type === "table" ? ["pagination", "sorting", "exportExcel", "exportPdf", "columnPicker", "drillDown", "filters", "pageSize"]
      : widget.type === "metric" ? ["comparison", "trend", "drillDown"] : ["drillDown"];
    for (const key of keys) {
      if (displayConfig[key] === undefined && oldConfig[key] !== undefined) displayConfig[key] = oldConfig[key];
    }
    return nextWidget;
  });
}

export function normalizeDashboardFilters(filters: unknown): DashboardFilter[] {
  const parsed = DashboardFiltersSchema.safeParse(filters ?? []);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? issue.path.join(".") : "filters";
    throw new ValidationError(
      `Cấu hình bộ lọc Dashboard không đúng hợp đồng tại [${path}]: ${issue?.message ?? "Dữ liệu không hợp lệ."}`,
    );
  }
  return parsed.data;
}

function toDashboardConfig(row: { widgets: Prisma.JsonValue } & Record<string, unknown>): DashboardConfig {
  const config = row as unknown as DashboardConfig;
  config.widgets = normalizeDashboardWidgets(row.widgets);
  config.filters = normalizeDashboardFilters(row.filters);
  return config;
}

function assertWidgetDisplayFields(widget: WidgetConfig): void {
  if (widget.type !== "table") return;
  const aggregate = widget.queryPlan.aggregate;
  const allowed = new Set(aggregate?.operation === "groupBy"
    ? [aggregate.field!, "value", "label"]
    : getAiReadResultFields(widget.queryPlan.resource));
  const fields = widget.displayConfig.columns.map((column) => column.key);
  if (new Set(fields).size !== fields.length) throw new ValidationError("Các cột bảng không được trùng nhau.");
  if (!widget.displayConfig.columns.some((column) => !column.hidden)) throw new ValidationError("Bảng cần có ít nhất một cột hiển thị.");
  const invalid = [...new Set(fields.filter((field) => !allowed.has(field)))];
  if (invalid.length > 0) {
    throw new ValidationError(
      `Widget [${widget.title}] dùng trường không tồn tại trong kết quả ${widget.queryPlan.resource}: ${invalid.join(", ")}. Các trường đầu ra hợp lệ: ${[...allowed].join(", ")}.`,
    );
  }
}

export async function getPublishedDashboards(access: AiAccessContext): Promise<DashboardConfig[]> {
  const allowedDomains = Array.from(access.allowedDomains).filter((domain) => domain !== "out_of_scope");
  const rows = await prisma.aiDynamicDashboard.findMany({
    where: {
      isPublished: true,
      domain: { in: [...new Set(["system", ...allowedDomains])] },
    },
    orderBy: [{ isFavorite: "desc" }, { orderIndex: "asc" }, { createdAt: "desc" }],
  });
  return rows.flatMap((row) => {
    try {
      return [toDashboardConfig(row)];
    } catch {
      // Legacy or malformed dashboards are not exposed as valid runtime UI.
      return [];
    }
  });
}

export async function getDashboardBySlug(
  rawSlug: string,
  access: AiAccessContext,
): Promise<DashboardConfig | null> {
  const decoded = decodeURIComponent(rawSlug).trim();
  const normalized = slugify(decoded);
  const row = await prisma.aiDynamicDashboard.findFirst({
    where: {
      OR: [
        { slug: rawSlug }, { slug: decoded }, { slug: normalized },
        { slug: { startsWith: normalized } },
        { title: { contains: decoded, mode: "insensitive" } },
      ],
      isPublished: true,
    },
    orderBy: { updatedAt: "desc" },
  });
  if (!row) return null;
  if (row.domain !== "system" && !access.allowedDomains.has(row.domain as AiDomain)) {
    throw new ForbiddenError(`Bạn không có quyền xem bảng điều khiển thuộc phân hệ [${row.domain}].`);
  }
  const config = toDashboardConfig(row);
  return { ...config, filters: await resolveDashboardControls(config.filters ?? [], access) };
}

export async function getDashboardForManagement(
  idOrSlug: string,
  access: AiAccessContext,
): Promise<DashboardConfig> {
  requireDashboardManager(access, "update");
  const row = await prisma.aiDynamicDashboard.findFirst({
    where: {
      OR: [
        { id: idOrSlug },
        { slug: idOrSlug },
        { title: { equals: idOrSlug, mode: "insensitive" } },
      ],
    },
    orderBy: { updatedAt: "desc" },
  });
  if (!row) throw new NotFoundError("Không tìm thấy Dashboard cần quản lý.");
  return toDashboardConfig(row);
}

export async function executeDashboardWidgets(
  widgets: WidgetConfig[],
  filterParams: Record<string, unknown> = {},
  access: AiAccessContext,
): Promise<Record<string, WidgetDataResult>> {
  const results: Record<string, WidgetDataResult> = {};
  const settled = await Promise.allSettled(widgets.map(async (widget) => {
    try {
      if (!widget.queryPlan) {
        throw new ValidationError(
          "Widget dùng SQL cũ đã bị vô hiệu hóa. Quản trị viên cần tạo lại widget bằng QueryPlan.",
        );
      }
      if (widget.type === "table") return await executeTableWidget(widget, filterParams, access);
      if (widget.type === "metric") return await executeMetricWidget(widget, filterParams, access);
      return await executeChartWidget(widget, filterParams, access);
    } catch (error) {
      return {
        widgetId: widget.id,
        success: false,
        error: error instanceof Error ? error.message : String(error),
      } satisfies WidgetDataResult;
    }
  }));
  for (const item of settled) {
    if (item.status === "fulfilled") results[item.value.widgetId] = item.value;
  }
  return results;
}

export async function loadDashboardWithData(
  slug: string,
  filterParams: Record<string, unknown>,
  access: AiAccessContext,
): Promise<DashboardDataPayload> {
  const dashboard = await getDashboardBySlug(slug, access);
  if (!dashboard) throw new NotFoundError(`Không tìm thấy bảng điều khiển: ${slug}`);
  return executeDashboardData(dashboard, filterParams, access);
}

export async function executeDashboardData(
  dashboard: DashboardConfig,
  filterParams: Record<string, unknown>,
  access: AiAccessContext,
): Promise<DashboardDataPayload> {
  const filters = dashboardRuntimeFilters(dashboard.filters, filterParams);
  if (usesEmployeePerformance(dashboard)) {
    try {
      const period = typeof filters.period === "string" ? filters.period : undefined;
      return { dashboard, results: {}, employeePerformance: { success: true, rows: await loadEmployeePerformance(period, access) } };
    } catch (error) {
      return { dashboard, results: {}, employeePerformance: { success: false, error: toUserMessage(error) } };
    }
  }
  return {
    dashboard,
    results: await executeDashboardWidgets(dashboard.widgets, filters, access),
  };
}

export type CreateDashboardInput = {
  title: string;
  slug?: string;
  description?: string;
  domain?: string;
  layout?: { columns: number; gap?: number };
  widgets: WidgetConfig[];
  filters?: DashboardFilter[];
  isPublished?: boolean;
};

export async function validateDynamicDashboardInput(
  input: CreateDashboardInput,
): Promise<{
  title: string;
  slug: string;
  domain: string;
  widgets: WidgetConfig[];
  filters: DashboardFilter[];
}> {
  const title = input.title.trim();
  if (!title) throw new ValidationError("Tiêu đề bảng điều khiển không được để trống.");
  const slug = input.slug?.trim() || slugify(title);
  if (!slug) throw new ValidationError("Slug bảng điều khiển không hợp lệ.");
  if (!Array.isArray(input.widgets) || input.widgets.length === 0) {
    throw new ValidationError("Bảng điều khiển phải có ít nhất một widget.");
  }
  const domain = input.domain?.trim() || "system";
  const widgets = normalizeDashboardWidgets(input.widgets, "new");
  const filters = normalizeDashboardFilters(input.filters);
  if (new Set(widgets.map((widget) => widget.id)).size !== widgets.length) {
    throw new ValidationError("Mã widget trong Dashboard không được trùng nhau.");
  }
  if (new Set(filters.map((filter) => filter.key)).size !== filters.length) {
    throw new ValidationError("Mã bộ lọc trong Dashboard không được trùng nhau.");
  }
  const sources = widgets.flatMap((widget) => widget.type === "table" || widget.type === "metric"
    ? [{ queryPlan: widget.queryPlan, parametersSchema: widget.parametersSchema }]
    : chartSources(widget));
  const boundWidgetParameters = new Set(sources.flatMap((source) => {
    const references = getQueryPlanParameterReferences(source.queryPlan);
    return Object.keys(parseQueryPlanParameters(source.parametersSchema).properties).filter((name) => references.has(name));
  }));
  for (const filter of filters) {
    if (filter.type === "employee") {
      const workerSources = sources.filter((source) => source.queryPlan.resource === "task" && source.queryPlan.workerId === "{{workerId}}");
      if (!workerSources.length || workerSources.some(({ parametersSchema }) => {
        const parameter = parametersSchema?.properties.workerId;
        return parameter?.type !== "string" || parameter.default != null || parameter.enum !== undefined || parametersSchema?.required.includes("workerId");
      })) {
        throw new ValidationError(`Bộ lọc [${filter.label}] cần nguồn task với queryPlan.workerId="{{workerId}}" và parametersSchema.properties.workerId={type:"string"}. Bỏ workerId khỏi required để chọn được tất cả nhân viên. Gửi widgets và filters trong cùng lượt sửa.`);
      }
    }
    if (!boundWidgetParameters.has(filter.key)) {
      throw new ValidationError(
        `Bộ lọc [${filter.label}] chưa liên kết với truy vấn widget: cần parametersSchema.properties.${filter.key} và placeholder {{${filter.key}}} trong queryPlan. Khi chỉnh Dashboard, gửi cùng widgets và filters để cập nhật liên kết.`,
      );
    }
  }
  for (const widget of widgets) {
    if (!widget.title || !widget.queryPlan) {
      throw new ValidationError(`Widget [${widget.id}] thiếu title hoặc queryPlan.`);
    }
    const validated = validateQueryPlanTemplate(widget.queryPlan, widget.parametersSchema);
    const widgetDomain = getQueryPlanDomain(validated.template.resource);
    if (domain !== "system" && widgetDomain !== domain) {
      throw new ValidationError(`Widget [${widget.title}] không thuộc phân hệ ${domain}.`);
    }
    assertWidgetDisplayFields(widget);
    if (widget.type !== "table") validateAnalyticalWidget(widget, domain);
    if (widget.type === "table") {
      try { tableFilterDefinitions(widget); } catch (error) { throw new ValidationError(error instanceof Error ? error.message : "Bộ lọc bảng không hợp lệ."); }
      if (widget.queryPlan.aggregate && widget.queryPlan.aggregate.operation !== "groupBy") throw new ValidationError("Widget bảng chỉ hỗ trợ dữ liệu chi tiết hoặc nhóm.");
    }
  }
  return { title, slug, domain, widgets, filters };
}

export async function dryRunDashboardWidgets(
  widgets: WidgetConfig[],
  access: AiAccessContext,
): Promise<void> {
  for (const widget of widgets) {
    const sources = widget.type === "table" || widget.type === "metric" ? [widget] : chartSources(widget);
    for (const source of sources) {
      const validated = validateQueryPlanTemplate(source.queryPlan, source.parametersSchema);
      const sampleArgs = buildSampleQueryPlanArguments(validated.parameters);
      const plan = materializeReadQueryPlan(source.queryPlan, source.parametersSchema, sampleArgs);
      await executeReadQueryPlan(plan, access);
    }
  }
}

export async function createDynamicDashboard(
  input: CreateDashboardInput,
  access: AiAccessContext,
): Promise<DashboardConfig> {
  requireDashboardManager(access, "create");
  const validated = await validateDynamicDashboardInput(input);
  let finalSlug = validated.slug;
  let counter = 1;
  while (await prisma.aiDynamicDashboard.findUnique({ where: { slug: finalSlug } })) {
    finalSlug = `${validated.slug}-${counter++}`;
  }
  const row = await prisma.aiDynamicDashboard.create({
    data: {
      slug: finalSlug,
      title: validated.title,
      description: input.description?.trim() || null,
      domain: validated.domain,
      layout: input.layout || { columns: 12, gap: 4 },
      widgets: validated.widgets as unknown as Prisma.InputJsonValue,
      filters: validated.filters as unknown as Prisma.InputJsonValue,
      isPublished: input.isPublished ?? true,
      createdBy: access.userId,
    },
  });
  return toDashboardConfig(row);
}

export const dashboardService = {
  getPublishedDashboards,
  getDashboardBySlug,
  getDashboardForManagement,
  executeDashboardData,
  executeDashboardWidgets,
  loadDashboardWithData,
  createDynamicDashboard,
  dryRunDashboardWidgets,
};
