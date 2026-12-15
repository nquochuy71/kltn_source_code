import { z } from "zod";
import { prisma } from "@/lib/db";
import { getEmployeeScopeWhere } from "@/lib/access-scope";
import { assertResourcePermission, canAccessResource } from "@/lib/access-policy";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { assertAiDomainAccess, type AiAccessContext } from "@/modules/ai/permissions";
import { executeReadQueryPlan, getQueryPlanDomain, ReadQueryPlanSchema } from "@/modules/ai/query-plan";
import { materializeReadQueryPlan, parseQueryPlanParameters } from "@/modules/ai/query-plan-template";
import { getAiReadResourceDefinition } from "@/modules/ai/resource-registry";
import { getAccessibleTaskDetailIds } from "@/modules/tasks/task-detail-access";
import { selectedTableColumns, tableFilterDefinitions, type DashboardFilterValues, type FilterControl } from "./table-capabilities";
import { CATEGORY_FILTERS, recordDetailHref, type DashboardRowTarget } from "./detail-links";
import type { DashboardFilter, TableWidgetConfig, WidgetDataResult } from "./types";

export const dashboardFilterValuesSchema = z.record(
  z.string().trim().min(1).max(64), z.union([z.string().max(200), z.number().finite(), z.boolean()]),
).refine((values) => Object.keys(values).length <= 10, "Quá nhiều bộ lọc.");

export const dashboardTableRequestSchema = z.object({
  page: z.number().int().min(1).max(1_000_001).default(1),
  pageSize: z.number().int().min(1).max(100).optional(),
  filters: dashboardFilterValuesSchema.default({}),
  sort: z.object({ field: z.string().trim().min(1).max(100), direction: z.enum(["asc", "desc"]) }).strict().optional(),
  columns: z.array(z.string().trim().min(1).max(100)).min(1).max(20).optional(),
}).strict();
export type DashboardTableRequest = z.input<typeof dashboardTableRequestSchema>;
export type DashboardTableSort = NonNullable<DashboardTableRequest["sort"]>;
export const dashboardTableExportRequestSchema = dashboardTableRequestSchema.pick({ filters: true, sort: true, columns: true })
  .extend({ globalFilters: dashboardFilterValuesSchema.default({}), format: z.enum(["xlsx", "pdf"]).default("xlsx") }).strict();
export const dashboardRowSelectionSchema = z.object({
  key: z.string().min(1).max(800), table: dashboardTableRequestSchema, fromDetails: z.boolean(),
}).strict();
export const MAX_UNPAGED_TABLE_ROWS = 5_000;

function assertTableReadAccess(widget: TableWidgetConfig, access: AiAccessContext) {
  const definition = getAiReadResourceDefinition(widget.queryPlan.resource);
  if (!definition) throw new ValidationError("Nguồn dữ liệu của bảng không hợp lệ.");
  assertAiDomainAccess(access, getQueryPlanDomain(widget.queryPlan.resource));
  assertResourcePermission(access, definition.policyResource, "read");
}

export async function resolveDashboardControls(controls: FilterControl[], access: AiAccessContext): Promise<FilterControl[]> {
  const needsDepartments = controls.some((control) => control.type === "department");
  const needsEmployees = controls.some((control) => control.type === "employee");
  if (!needsDepartments && !needsEmployees) return controls;

  const canChooseWorkers = needsEmployees && access.allowedDomains.has("tasks") && canAccessResource(access, "task", "read");
  const organizationTaskScope = access.role === "CEO" || access.role === "MANAGER";
  const employeeScope = needsDepartments || (canChooseWorkers && !organizationTaskScope)
    ? await getEmployeeScopeWhere(access) : {};
  const [departments, employees] = await Promise.all([
    needsDepartments ? prisma.department.findMany({
      where: { users: { some: { ...employeeScope, active: true, deletedAt: null } } },
      select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }],
    }) : [],
    canChooseWorkers ? prisma.user.findMany({
      where: { ...(organizationTaskScope ? {} : employeeScope), deletedAt: null, active: true },
      select: { id: true, name: true, employeeProfile: { select: { code: true } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }) : [],
  ]);
  return controls.map((control) => {
    if (control.type === "department") return { ...control, options: departments.map(({ id, name }) => ({ value: id, label: name })) };
    if (control.type === "employee") return { ...control, options: employees.map(({ id, name, employeeProfile }) => ({
      value: id, label: employeeProfile?.code ? `${name} (${employeeProfile.code})` : name,
    })) };
    return control;
  });
}

export function validateDashboardFilterValues(definitions: readonly FilterControl[], raw: unknown): DashboardFilterValues {
  const input = dashboardFilterValuesSchema.parse(raw);
  const known = new Set(definitions.map((definition) => definition.key));
  if (Object.keys(input).some((key) => !known.has(key))) throw new ValidationError("Bộ lọc không được Dashboard hỗ trợ.");
  const values: DashboardFilterValues = {};
  for (const definition of definitions) {
    const rawValue = input[definition.key] ?? definition.default;
    if (rawValue === undefined) continue;
    const value = typeof rawValue === "string" ? rawValue.trim() : rawValue;
    if (value === "") { values[definition.key] = ""; continue; }
    if (definition.options?.length && !definition.options.some((option) => option.value === String(value))) {
      throw new ValidationError(`Giá trị bộ lọc ${definition.label} không hợp lệ.`);
    }
    if (definition.type === "department" && !definition.options?.some((option) => option.value === String(value))) {
      throw new ValidationError("Phòng ban không thuộc phạm vi được phép xem.");
    }
    if (definition.type === "employee" && !definition.options?.some((option) => option.value === value)) {
      throw new ValidationError("Nhân viên không thuộc phạm vi được phép xem.");
    }
    if (definition.type === "date" && !z.iso.date().safeParse(value).success) throw new ValidationError(`Ngày của bộ lọc ${definition.label} không hợp lệ.`);
    if (definition.type === "period" && value !== "all_time" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(value))) throw new ValidationError("Kỳ phải có dạng YYYY-MM.");
    values[definition.key] = definition.valueType === "boolean" ? value === true || value === "true" : value;
  }
  return values;
}

export function dashboardRuntimeFilters(definitions: DashboardFilter[] | null | undefined, values: unknown) {
  return validateDashboardFilterValues(definitions ?? [], values);
}

/** Explicitly clearing a dashboard control must also clear its parameter default. */
export function materializeDashboardQueryPlan(widget: Pick<TableWidgetConfig, "queryPlan" | "parametersSchema">, globalValues: Record<string, unknown>) {
  const parameters = parseQueryPlanParameters(widget.parametersSchema);
  const args = Object.fromEntries(Object.entries(globalValues).filter(([key, value]) => key in parameters.properties && value !== undefined));
  for (const [key, value] of Object.entries(args)) {
    if (value === "") {
      delete args[key];
      parameters.properties[key] = { ...parameters.properties[key], default: undefined };
    }
  }
  return materializeReadQueryPlan(widget.queryPlan, parameters, args);
}

export async function resolveDashboardTableQuery(widget: TableWidgetConfig, globalValues: Record<string, unknown>, access: AiAccessContext, filters: DashboardFilterValues) {
  assertTableReadAccess(widget, access);
  const controls = await resolveDashboardControls(tableFilterDefinitions(widget), access);
  const filterValues = validateDashboardFilterValues(controls, filters);
  const base = materializeDashboardQueryPlan(widget, globalValues);
  const input: Record<string, unknown> = { ...base };
  for (const control of controls) {
    if (Object.hasOwn(filters, control.key)) delete input[control.key];
    const value = filterValues[control.key];
    if (value !== undefined && value !== "" && !(control.type === "period" && value === "all_time")) input[control.key] = value;
  }
  return { base, input, controls, filterValues };
}

function rowTarget(plan: ReturnType<typeof ReadQueryPlanSchema.parse>, row: Record<string, unknown>): DashboardRowTarget | null {
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field;
    if (!field) return null;
    const category = row[field];
    const filter = CATEGORY_FILTERS[plan.resource]?.[field];
    const planField = filter && (plan as Record<string, unknown>)[filter];
    const linkable = filter && (typeof category === "boolean" || (typeof category === "string" && category.length > 0 && category.length <= 200))
      && (planField === undefined || planField === category);
    return { key: JSON.stringify([field, category]), ...(linkable ? { category } : {}) };
  }
  if (plan.resource === "attendance" && typeof row.userId === "string" && typeof row.date === "string") {
    return { key: JSON.stringify([row.userId, row.date]) };
  }
  return typeof row.id === "string" && row.id ? { key: row.id } : null;
}

async function tableRowNavigation(plan: ReturnType<typeof ReadQueryPlanSchema.parse>, data: unknown[], access: AiAccessContext) {
  const rows = data.map((row) => row && typeof row === "object" ? row as Record<string, unknown> : null);
  const taskIds = plan.resource === "task" && !plan.aggregate
    ? await getAccessibleTaskDetailIds(access, rows.flatMap((row) => row && typeof row.id === "string" ? [{
      id: row.id,
      type: typeof row.type === "string" ? row.type : null,
      managerId: typeof row.managerId === "string" ? row.managerId : null,
      assigneeId: typeof row.assigneeId === "string" ? row.assigneeId : null,
      executorId: typeof row.executorId === "string" ? row.executorId : null,
    }] : [])) : undefined;
  return {
    rowLinks: rows.map((row) => {
      if (!row || plan.aggregate || (taskIds && (typeof row.id !== "string" || !taskIds.has(row.id)))) return null;
      return recordDetailHref(plan.resource, row);
    }),
    rowTargets: rows.map((row) => row ? rowTarget(plan, row) : null),
  };
}

/** The client supplies only page/filter values. Resource, columns and predicates stay in the saved widget. */
export async function executeTableWidget(
  widget: TableWidgetConfig,
  globalValues: Record<string, unknown>,
  access: AiAccessContext,
  rawRequest: DashboardTableRequest = {},
  mode: "view" | "export" | "pdf" = "view",
  signal?: AbortSignal,
): Promise<WidgetDataResult> {
  if (mode === "export" && widget.displayConfig.exportExcel !== true) throw new ForbiddenError("Bảng này đã tắt xuất Excel.");
  if (mode === "pdf" && widget.displayConfig.exportPdf !== true) throw new ForbiddenError("Bảng này đã tắt xuất PDF.");
  const request = dashboardTableRequestSchema.parse(rawRequest);
  const columns = selectedTableColumns(widget, request.columns);
  const { base, input, controls, filterValues } = await resolveDashboardTableQuery(widget, globalValues, access, request.filters);
  if (base.aggregate && base.aggregate.operation !== "groupBy") throw new ValidationError("Bảng hỗ trợ dữ liệu chi tiết hoặc nhóm; số tổng hợp cần dùng widget chỉ số.");
  const sortingFields = widget.displayConfig.sorting ? widget.displayConfig.columns.map((column) => column.key).filter((field) =>
    base.aggregate?.operation === "groupBy" ? [base.aggregate.field, "label", "value"].includes(field)
      : ReadQueryPlanSchema.safeParse({ ...input, orderBy: field }).success,
  ) : [];
  if (request.sort) {
    if (!sortingFields.includes(request.sort.field)) throw new ValidationError("Bảng không cho phép sắp xếp theo cột này.");
    input.orderDirection = request.sort.direction;
    if (base.aggregate?.operation === "groupBy") input.groupSort = request.sort.field === base.aggregate.field ? "key" : request.sort.field;
    else input.orderBy = request.sort.field;
  }
  const paginated = mode === "view" && widget.displayConfig.pagination !== false;
  const pageSize = request.pageSize ?? widget.displayConfig.pageSize ?? widget.queryPlan.limit ?? 10;
  const plan = ReadQueryPlanSchema.parse({ ...input, limit: paginated ? pageSize : 100, offset: paginated ? (request.page - 1) * pageSize : 0 });
  const effectiveValues: DashboardFilterValues = { ...filterValues };
  for (const control of controls) {
    const value = (plan as unknown as Record<string, unknown>)[control.key];
    if (typeof value === "string" || typeof value === "boolean" || typeof value === "number") effectiveValues[control.key] = value;
  }
  const metadata = {
    filters: controls, filterValues: effectiveValues, columns,
    ...(widget.displayConfig.sorting ? { sorting: { fields: sortingFields, field: request.sort?.field ?? (!base.aggregate && sortingFields.includes(plan.orderBy) ? plan.orderBy : undefined), direction: plan.orderDirection } } : {}),
  };
  signal?.throwIfAborted();
  let result = await executeReadQueryPlan(plan, access);
  const total = result.paginationTotal ?? result.total;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(request.page, totalPages);
  if (paginated && page !== request.page) result = await executeReadQueryPlan({ ...plan, offset: (page - 1) * pageSize }, access);
  const rowsOf = (batch: typeof result) => {
    const aggregate = batch.aggregate;
    return aggregate?.operation === "groupBy"
      ? aggregate.groups.map((group) => ({ [aggregate.field]: group.key, label: group.label ?? String(group.key ?? "Chưa xác định"), value: group.value }))
      : batch.results;
  };
  const data = [...rowsOf(result)];
  if (!paginated) {
    if (total > MAX_UNPAGED_TABLE_ROWS) {
      const message = `Kết quả vượt ${MAX_UNPAGED_TABLE_ROWS.toLocaleString("vi-VN")} dòng. Hãy thu hẹp bộ lọc${mode === "view" ? " hoặc bật phân trang" : " để xuất tệp"}.`;
      if (mode !== "view") throw new ValidationError(message);
      return { widgetId: widget.id, success: false, error: message, ...metadata };
    }
    for (let offset = plan.limit; offset < total; offset += plan.limit) {
      signal?.throwIfAborted();
      const batch = await executeReadQueryPlan({ ...plan, offset }, access);
      if ((batch.paginationTotal ?? batch.total) > MAX_UNPAGED_TABLE_ROWS) throw new ValidationError("Dữ liệu vượt giới hạn. Hãy thu hẹp bộ lọc.");
      const rows = rowsOf(batch);
      if (!rows.length && offset < (batch.paginationTotal ?? batch.total)) throw new ValidationError("Dữ liệu vừa thay đổi. Vui lòng tải lại bảng.");
      data.push(...rows);
    }
    if (data.length !== total) throw new ValidationError("Dữ liệu vừa thay đổi. Vui lòng tải lại bảng.");
  }
  return {
    widgetId: widget.id, success: true, data, rowCount: data.length,
    ...(paginated ? { pagination: { page, pageSize, total, totalPages } } : {}),
    ...metadata,
    ...(mode === "view" ? await tableRowNavigation(plan, data, access) : {}),
  };
}
