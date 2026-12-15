/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { AiAccessContext } from "@/modules/ai/permissions";
import type { ChartWidgetConfig, MetricWidgetConfig, TableWidgetConfig, WidgetConfig } from "../types";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/db", () => ({
  prisma: {
    aiDynamicDashboard: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    department: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
    task: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/access-scope", () => ({ getEmployeeScopeWhere: vi.fn() }));
vi.mock("@/lib/rbac", async (original) => ({ ...await original<typeof import("@/lib/rbac")>(), getSubordinateUserIds: vi.fn() }));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/modules/ai/permissions", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/modules/ai/permissions")>(), buildAiAccessContext: vi.fn(),
}));

vi.mock("@/modules/ai/query-plan", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/ai/query-plan")>();
  return { ...actual, executeReadQueryPlan: vi.fn() };
});

import { prisma } from "@/lib/db";
import { executeReadQueryPlan, ReadQueryPlanSchema } from "@/modules/ai/query-plan";
import { normalizeCanonicalToolCall } from "@/modules/ai/tools/tool-contract";
import { dashboardService, normalizeDashboardWidgets, preserveDashboardWidgetOptions, validateDynamicDashboardInput } from "../dashboard-service";
import { dashboardRuntimeFilters, executeTableWidget, materializeDashboardQueryPlan, MAX_UNPAGED_TABLE_ROWS, resolveDashboardControls } from "../table-service";
import { selectedTableColumns, tableFilterDefinitions } from "../table-capabilities";
import { getEmployeeScopeWhere } from "@/lib/access-scope";
import { getSubordinateUserIds } from "@/lib/rbac";
import { getActor } from "@/lib/actor";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { getDashboardDetailsAction, getDashboardTableAction } from "../dashboard-actions";
import { POST as exportTable } from "@/app/api/dashboards/[slug]/tables/[widgetId]/export/route";
import { renderDashboardTableExcel } from "../table-export";
import { audit } from "@/lib/audit";
import { executeChartWidget, executeMetricWidget, validateAnalyticalWidget } from "../analytical-service";
import { buildDrillDownTable } from "../drill-down";
import { dashboardDetailHref, recordDetailHref } from "../detail-links";
import { DashboardFilterSchema, DashboardWidgetSchema, DashboardWidgetsSchema } from "../widget-schema";
import { buildMultiSeriesChartData, getChartCategoryLabel } from "../components/widgets/chart-data";

const ceoAccess: AiAccessContext = {
  userId: "usr-ceo-test",
  role: "CEO",
  permissions: new Set(["ai.chat", "ai.configure", "crm.view", "tasks.view"]),
  allowedDomains: new Set(["system", "knowledge", "crm", "tasks"]),
};

function widget(overrides: Partial<WidgetConfig> = {}): WidgetConfig {
  return {
    id: "w1",
    type: "table",
    title: "Khách hàng",
    gridSpan: { cols: 12, rows: 1 },
    queryPlan: { resource: "customer", action: "read", limit: 10 },
    resultMode: "rows",
    displayConfig: {
      columns: [{ key: "name", header: "Khách hàng" }],
    },
    ...overrides,
  } as WidgetConfig;
}

describe("DashboardService - scoped QueryPlan dashboards", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chỉ trả dashboard thuộc domain tài khoản được phép", async () => {
    (prisma.aiDynamicDashboard.findMany as any).mockResolvedValue([]);
    await dashboardService.getPublishedDashboards(ceoAccess);
    expect(prisma.aiDynamicDashboard.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isPublished: true, domain: { in: expect.arrayContaining(["system", "crm"]) } },
    }));
  });

  it("resolves the employee dropdown under task access and applies the same worker binding to the query", async () => {
    const workerFilter = DashboardFilterSchema.parse({ key: "workerId", type: "employee", label: "Nhân viên" });
    expect(DashboardFilterSchema.safeParse({ ...workerFilter, key: "search" }).success).toBe(false);
    const access: AiAccessContext = { ...ceoAccess, userId: "A", role: "ACCOUNTANT" };
    vi.mocked(getEmployeeScopeWhere).mockResolvedValue({ id: "A" });
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "A", name: "Synthetic Employee", employeeProfile: { code: "NV01" } }] as never);
    const controls = await resolveDashboardControls([workerFilter], access);
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "A", active: true, deletedAt: null } }));
    expect(controls[0].options).toEqual([{ label: "Synthetic Employee (NV01)", value: "A" }]);
    expect(() => dashboardRuntimeFilters([workerFilter], { workerId: "A" })).toThrow();
    expect(() => dashboardRuntimeFilters(controls, { workerId: "B" })).toThrow();

    const query = { queryPlan: { resource: "task" as const, action: "read" as const, workerId: "{{workerId}}" },
      parametersSchema: { type: "object" as const, properties: { workerId: { type: "string" as const } }, required: [] } };
    expect(materializeDashboardQueryPlan(query, dashboardRuntimeFilters(controls, { workerId: "A" }))).toMatchObject({ workerId: "A" });
    expect(materializeDashboardQueryPlan(query, dashboardRuntimeFilters(controls, { workerId: "" }))).not.toMatchObject({ workerId: expect.anything() });
    const denied = await resolveDashboardControls([workerFilter], { ...access, allowedDomains: new Set(["crm"]) });
    expect(denied[0].options).toEqual([]);
    expect(prisma.user.findMany).toHaveBeenCalledOnce();
    await expect(validateDynamicDashboardInput({
      title: "Synthetic tasks", domain: "tasks", filters: [workerFilter],
      widgets: [widget({ ...query, parametersSchema: { ...query.parametersSchema, required: ["workerId"] },
        displayConfig: { columns: [{ key: "title", header: "Công việc" }] } })],
    })).rejects.toThrow("Bỏ workerId khỏi required");
  });

  it("từ chối dashboard ngoài domain", async () => {
    (prisma.aiDynamicDashboard.findFirst as any).mockResolvedValue({
      id: "d1",
      slug: "finance",
      title: "Finance",
      domain: "finance",
      widgets: [],
      isPublished: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await expect(dashboardService.getDashboardBySlug("finance", ceoAccess)).rejects.toThrow(/không có quyền/);
  });

  it("đọc cấu hình Dashboard theo slug để AI sửa đúng bản ghi", async () => {
    (prisma.aiDynamicDashboard.findFirst as any).mockResolvedValue({
      id: "dashboard-1",
      slug: "tong-quan-crm",
      title: "Tổng quan CRM",
      description: null,
      domain: "crm",
      layout: { columns: 12, gap: 4 },
      widgets: [widget()],
      filters: [],
      isPublished: true,
      isFavorite: false,
      orderIndex: 0,
      createdBy: "usr-ceo-test",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const dashboard = await dashboardService.getDashboardForManagement("tong-quan-crm", ceoAccess);

    expect(dashboard.id).toBe("dashboard-1");
    expect(prisma.aiDynamicDashboard.findFirst).toHaveBeenCalledWith({
      where: {
        OR: [
          { id: "tong-quan-crm" },
          { slug: "tong-quan-crm" },
          { title: { equals: "tong-quan-crm", mode: "insensitive" } },
        ],
      },
      orderBy: { updatedAt: "desc" },
    });
  });

  it("chạy widget qua QueryPlan và dùng total cho metric", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({
      resource: "customer",
      action: "read",
      scopeApplied: true,
      total: 41,
      rowCount: 1,
      results: [{ name: "A" }],
    });
    const results = await dashboardService.executeDashboardWidgets([
      widget({ type: "metric", resultMode: "total" }),
    ], {}, ceoAccess);
    expect(results.w1).toMatchObject({ success: true, data: [{ value: 41 }] });
    expect(executeReadQueryPlan).toHaveBeenCalledWith(expect.objectContaining({
      resource: "customer",
      action: "read",
    }), ceoAccess);
  });

  it("không truyền bộ lọc period cho widget không khai báo tham số này", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({
      resource: "customer",
      action: "read",
      scopeApplied: true,
      total: 1,
      rowCount: 1,
      results: [{ name: "A" }],
    });

    const results = await dashboardService.executeDashboardWidgets(
      [widget()],
      { period: "2026-09" },
      ceoAccess,
    );

    expect(results.w1.success).toBe(true);
    expect(executeReadQueryPlan).toHaveBeenCalledWith(
      expect.not.objectContaining({ period: expect.anything() }),
      ceoAccess,
    );
  });

  it("chỉ truyền period cho widget đã khai báo parametersSchema", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({
      resource: "task",
      action: "read",
      scopeApplied: true,
      total: 0,
      rowCount: 0,
      results: [],
    });
    const periodWidget = widget({
      queryPlan: { resource: "task", action: "read", period: "{{period}}" },
      parametersSchema: {
        type: "object",
        properties: { period: { type: "string" } },
        required: [],
      },
      displayConfig: { columns: [{ key: "title", header: "Công việc" }] },
    });

    const results = await dashboardService.executeDashboardWidgets(
      [periodWidget],
      { period: "2026-09", ignored: "value" },
      ceoAccess,
    );

    expect(results.w1.success).toBe(true);
    expect(executeReadQueryPlan).toHaveBeenCalledWith(
      expect.objectContaining({ resource: "task", period: "2026-09" }),
      ceoAccess,
    );
  });

  it("từ chối bộ lọc Kỳ không liên kết truy vấn, kể cả khi chỉ khai báo tham số", async () => {
    const filters = [{ key: "period", type: "period" as const, label: "Kỳ", default: "all_time" }];
    const parameterOptions: Array<WidgetConfig["parametersSchema"]> = [undefined, {
      type: "object", properties: { period: { type: "string" } }, required: [],
    }];
    for (const parametersSchema of parameterOptions) {
      await expect(validateDynamicDashboardInput({
        title: "Top nhân viên", domain: "tasks", filters,
        widgets: [widget({
          queryPlan: { resource: "task", action: "read", aggregate: { operation: "groupBy", field: "workerId" } },
          parametersSchema,
          displayConfig: { columns: [{ key: "label", header: "Nhân viên" }, { key: "value", header: "Số việc" }] },
        })],
      })).rejects.toThrow("placeholder {{period}}");
    }
    expect(prisma.aiDynamicDashboard.create).not.toHaveBeenCalled();
  });

  it("chấp nhận bộ lọc Kỳ được gắn vào cả bảng và biểu đồ top nhân viên", async () => {
    const queryPlan: WidgetConfig["queryPlan"] = {
      resource: "task", action: "read", period: "{{period}}",
      aggregate: { operation: "groupBy", field: "workerId" }, limit: 10, orderDirection: "desc",
    };
    const parametersSchema: NonNullable<WidgetConfig["parametersSchema"]> = { type: "object", properties: { period: { type: "string" } }, required: [] };
    const validated = await validateDynamicDashboardInput({
      title: "Top 10 nhân viên", domain: "tasks",
      filters: [{ key: "period", type: "period", label: "Kỳ", default: "all_time" }],
      widgets: [widget({
        queryPlan, parametersSchema,
        displayConfig: { columns: [{ key: "label", header: "Nhân viên" }, { key: "value", header: "Số việc" }] },
      }), widget({
        id: "chart", type: "bar_chart", queryPlan, parametersSchema,
        displayConfig: { categoryField: "label", series: [{ key: "value", name: "Số việc" }] },
      })],
    });
    expect(validated.widgets).toHaveLength(2);
  });

  it("không cho bảng tổng hợp dùng trường chi tiết không còn tồn tại sau groupBy", async () => {
    await expect(validateDynamicDashboardInput({
      title: "Top nhân viên", domain: "tasks", widgets: [widget({
        queryPlan: { resource: "task", action: "read", aggregate: { operation: "groupBy", field: "workerId" } },
        displayConfig: { columns: [{ key: "workerName", header: "Nhân viên" }] },
      })],
    })).rejects.toThrow("Các trường đầu ra hợp lệ: workerId, value, label");
  });

  it("Từ trước đến nay bỏ hạn chế kỳ ngay cả khi widget có kỳ mặc định", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({
      resource: "task", action: "read", scopeApplied: true, total: 3, rowCount: 0, results: [],
      aggregate: { operation: "groupBy", field: "workerId", groups: [{ key: "worker-1", label: "Nguyễn Minh Châu", value: 3 }] },
    });
    const results = await dashboardService.executeDashboardWidgets([widget({
      queryPlan: { resource: "task", action: "read", period: "{{period}}", aggregate: { operation: "groupBy", field: "workerId" }, limit: 10 },
      parametersSchema: { type: "object", properties: { period: { type: "string", default: "2026-10" } }, required: [] },
      displayConfig: { columns: [{ key: "label", header: "Nhân viên" }] },
    })], { period: "all_time" }, ceoAccess);
    expect(executeReadQueryPlan).toHaveBeenCalledWith(expect.not.objectContaining({ period: expect.anything() }), ceoAccess);
    expect(results.w1.data).toEqual([{ workerId: "worker-1", label: "Nguyễn Minh Châu", value: 3 }]);
  });

  it("vô hiệu hóa widget SQL cũ thay vì thực thi raw query", async () => {
    const malformedWidget = { ...widget(), queryPlan: null } as unknown as WidgetConfig;
    const results = await dashboardService.executeDashboardWidgets([
      malformedWidget,
    ], {}, ceoAccess);
    expect(results.w1.success).toBe(false);
    expect(results.w1.error).toMatch(/SQL cũ đã bị vô hiệu hóa/);
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });

  it("chỉ CEO được tạo dashboard QueryPlan", async () => {
    const input = { title: "CRM", domain: "crm", widgets: [widget()] };
    await expect(dashboardService.createDynamicDashboard(input, {
      ...ceoAccess,
      role: "ACCOUNTANT",
    })).rejects.toThrow(/Quản trị viên/);
  });

  it("tạo dashboard hợp lệ và không lưu SQL", async () => {
    (prisma.aiDynamicDashboard.findUnique as any).mockResolvedValue(null);
    (prisma.aiDynamicDashboard.create as any).mockImplementation(({ data }: any) => Promise.resolve({
      id: "d1",
      ...data,
      isFavorite: false,
      orderIndex: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const created = await dashboardService.createDynamicDashboard({
      title: "CRM",
      domain: "crm",
      widgets: [widget()],
    }, ceoAccess);
    expect(created.widgets[0].queryPlan).toMatchObject({ resource: "customer" });
    expect(prisma.aiDynamicDashboard.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ widgets: expect.any(Array) }),
    }));
  });

  it("từ chối trường hiển thị không thuộc output contract của resource", async () => {
    await expect(dashboardService.createDynamicDashboard({
      title: "HR",
      domain: "hr",
      widgets: [widget({
        queryPlan: { resource: "employee", action: "read" },
        displayConfig: { columns: [{ key: "unknownDepartment", header: "Phòng ban" }] },
      })],
    }, ceoAccess)).rejects.toThrow(/unknownDepartment/);
  });
});

describe("Dashboard table pagination and filters", () => {
  const hrAccess: AiAccessContext = { ...ceoAccess, permissions: new Set(["hr.view"]), allowedDomains: new Set(["system", "hr"]) };
  const table = (overrides: Partial<TableWidgetConfig> = {}) => widget(overrides) as TableWidgetConfig;
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getEmployeeScopeWhere).mockResolvedValue({ id: { in: ["self", "staff"] } });
    vi.mocked(prisma.department.findMany).mockResolvedValue([{ id: "dep-allowed", name: "Kế toán" }] as never);
    vi.mocked(executeReadQueryPlan).mockImplementation(async (rawPlan) => {
      const plan = ReadQueryPlanSchema.parse(rawPlan);
      return {
      resource: plan.resource, action: "read", scopeApplied: true, total: 29,
      rowCount: Math.min(29 - (plan.offset ?? 0), plan.limit),
      results: Array.from({ length: 29 }, (_, index) => ({ id: String(index), name: `Employee ${index}` })).slice(plan.offset ?? 0, (plan.offset ?? 0) + plan.limit),
      };
    });
  });

  it("legacy limit=10 becomes a page size; all 29 records are accessible without overlap", async () => {
    const pages = await Promise.all([1, 2, 3].map((page) => executeTableWidget(table(), {}, ceoAccess, { page })));
    expect(pages.map((result) => result.rowCount)).toEqual([10, 10, 9]);
    expect(pages[0].pagination).toEqual({ page: 1, pageSize: 10, total: 29, totalPages: 3 });
    expect(new Set(pages.flatMap((result) => (result.data as Array<{ id: string }>).map((row) => row.id))).size).toBe(29);
  });

  it("new tables default to 10 rows and support page size changes and removed last pages", async () => {
    const config = table({ queryPlan: { resource: "customer", action: "read" } });
    expect((await executeTableWidget(config, {}, ceoAccess)).pagination?.pageSize).toBe(10);
    expect((await executeTableWidget(config, {}, ceoAccess, { page: 8, pageSize: 25 })).pagination).toEqual({ page: 2, pageSize: 25, total: 29, totalPages: 2 });
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 25, limit: 25 }), ceoAccess);
  });

  it("attendance filters are validated, scoped and passed together to the backend", async () => {
    const config = table({ queryPlan: { resource: "attendance", action: "read" } });
    const filters = { search: "Khoa", date: "2026-11-05", departmentId: "dep-allowed", attendanceStatus: "LATE" };
    const result = await executeTableWidget(config, {}, hrAccess, { page: 2, filters });
    expect(executeReadQueryPlan).toHaveBeenCalledWith(expect.objectContaining({ ...filters, offset: 10 }), hrAccess);
    expect(result.filters?.map((item) => item.key)).toEqual(["search", "date", "departmentId", "attendanceStatus"]);
    expect(result.filterValues).toMatchObject(filters);
    expect(prisma.department.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { users: { some: { id: { in: ["self", "staff"] }, active: true, deletedAt: null } } },
    }));
  });

  it.each([
    { page: 0 }, { pageSize: 101 }, { filters: { customerId: "forged" } },
    { queryPlan: { resource: "invoice", action: "read" } },
  ])("rejects malformed or unsupported table request %j", async (request) => {
    await expect(executeTableWidget(table(), {}, ceoAccess, request)).rejects.toThrow();
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    { departmentId: "dep-outside" }, { date: "2026-02-30" }, { attendanceStatus: "made-up" },
  ])("rejects invalid attendance filters %j before querying records", async (filters) => {
    await expect(executeTableWidget(table({ queryPlan: { resource: "attendance", action: "read" } }), {}, hrAccess, { filters })).rejects.toThrow();
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });

  it("does not load departments or records after domain or permission is revoked", async () => {
    const config = table({ queryPlan: { resource: "attendance", action: "read" } });
    await expect(executeTableWidget(config, {}, { ...hrAccess, role: "MANAGER", permissions: new Set() })).rejects.toThrow();
    await expect(executeTableWidget(config, {}, ceoAccess)).rejects.toThrow();
    expect(prisma.department.findMany).not.toHaveBeenCalled();
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });

  it("preserves fixed predicates and global bindings; no duplicate local controls", async () => {
    const config = table({ queryPlan: { resource: "attendance", action: "read", date: "{{date}}", attendanceStatus: "LATE" },
      parametersSchema: { type: "object", properties: { date: { type: "string" } }, required: [] } });
    expect(tableFilterDefinitions(config).map((item) => item.key)).toEqual(["search", "departmentId"]);
    await expect(executeTableWidget(config, { date: "2026-11-05" }, hrAccess, { filters: { date: "2026-11-06" } })).rejects.toThrow();
    await executeTableWidget(config, { date: "2026-11-05" }, hrAccess);
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ date: "2026-11-05", attendanceStatus: "LATE" }), hrAccess);
  });

  it("explicitly selected local filters can clear defaults without restoring them on page 2", async () => {
    const config = table({ queryPlan: { resource: "customer", action: "read", customerType: "HO_KINH_DOANH" }, displayConfig: { columns: [{ key: "name", header: "Khách hàng" }], filters: ["customerType"] } });
    const first = await executeTableWidget(config, {}, ceoAccess, { filters: { customerType: "" } });
    await executeTableWidget(config, {}, ceoAccess, { page: 2, filters: first.filterValues });
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.not.objectContaining({ customerType: expect.anything() }), ceoAccess);
  });

  it("clears a global selection even if the parameter has a default", () => {
    const config = table({ queryPlan: { resource: "customer", action: "read", customerType: "{{kind}}" }, parametersSchema: { type: "object", properties: { kind: { type: "string", default: "HO_KINH_DOANH" } }, required: [] } });
    const filters = dashboardRuntimeFilters([{ key: "kind", type: "select", label: "Loại", default: "HO_KINH_DOANH", options: [{ label: "Hộ", value: "HO_KINH_DOANH" }] }], { kind: "" });
    expect(materializeDashboardQueryPlan(config, filters)).not.toHaveProperty("customerType");
    expect(() => dashboardRuntimeFilters([], { forged: "value" })).toThrow();
  });

  it("empty result has a valid first page and a grouped table uses group count", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValueOnce({ resource: "customer", action: "read", scopeApplied: true, total: 0, rowCount: 0, results: [] });
    expect((await executeTableWidget(table(), {}, ceoAccess)).pagination).toEqual({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
    vi.mocked(executeReadQueryPlan).mockResolvedValueOnce({ resource: "customer", action: "read", scopeApplied: true, total: 200, paginationTotal: 12, rowCount: 0, results: [], aggregate: { operation: "groupBy", field: "customerType", groups: [{ key: "HO_KINH_DOANH", value: 100 }] } });
    const result = await executeTableWidget(table({ queryPlan: { resource: "customer", action: "read", aggregate: { operation: "groupBy", field: "customerType" } } }), {}, ceoAccess);
    expect(result.pagination?.total).toBe(12);
    expect(result.data).toEqual([{ customerType: "HO_KINH_DOANH", label: "HO_KINH_DOANH", value: 100 }]);
  });

  it("the page action loads only a saved table and rebuilds permissions on each request", async () => {
    vi.mocked(getActor).mockResolvedValue({ userId: ceoAccess.userId, role: "CEO" } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue(ceoAccess);
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ id: "d1", slug: "crm", title: "CRM", domain: "crm", widgets: [table()], filters: [], isPublished: true, createdAt: new Date(), updatedAt: new Date() } as never);
    expect((await getDashboardTableAction("crm", "w1", { page: 2 })).success).toBe(true);
    expect((await getDashboardTableAction("crm", "not-saved", { page: 1 })).success).toBe(false);
    vi.mocked(buildAiAccessContext).mockResolvedValue({ ...ceoAccess, role: "SALES", permissions: new Set() });
    expect((await getDashboardTableAction("crm", "w1", { page: 2 })).success).toBe(false);
    expect(buildAiAccessContext).toHaveBeenCalledTimes(3);
    expect(executeReadQueryPlan).toHaveBeenCalledTimes(1);
  });

  it("a new table plus Excel enables only those requested features; legacy dashboards keep theirs", async () => {
    const config = table({ displayConfig: { columns: [{ key: "name", header: "Name" }], exportExcel: true } });
    const validated = await validateDynamicDashboardInput({ title: "Table and Excel", domain: "crm", widgets: [config] });
    const saved = validated.widgets[0] as TableWidgetConfig;
    expect(saved.displayConfig).toMatchObject({ exportExcel: true, pagination: false, sorting: false, filters: [] });
    const result = await executeTableWidget(saved, {}, ceoAccess);
    expect(result.rowCount).toBe(29);
    expect(result.filters).toEqual([]);
    expect(result.pagination).toBeUndefined();
    expect(result.sorting).toBeUndefined();
    expect(normalizeDashboardWidgets([table()])[0].displayConfig).toMatchObject({ pagination: true, filters: ["search", "customerType", "serviceStatus"] });
  });

  it("removes one option while preserving the table, columns and other options", () => {
    const previous = table({ displayConfig: { columns: [{ key: "name", header: "Name" }], pagination: true, pageSize: 25, sorting: true, exportExcel: true, filters: ["search"] } });
    const next = table({ displayConfig: { columns: previous.displayConfig.columns, exportExcel: false } });
    expect(preserveDashboardWidgetOptions([next], [previous])[0].displayConfig).toMatchObject({ ...previous.displayConfig, exportExcel: false });
  });

  it("turning paging off retrieves all batches instead of silently keeping the first ten rows", async () => {
    vi.mocked(executeReadQueryPlan).mockImplementation(async (raw) => {
      const plan = ReadQueryPlanSchema.parse(raw);
      const rows = Array.from({ length: 205 }, (_, index) => ({ name: `Employee ${index}` })).slice(plan.offset ?? 0, (plan.offset ?? 0) + plan.limit);
      return { resource: "customer", action: "read", scopeApplied: true, total: 205, rowCount: rows.length, results: rows };
    });
    const config = table({ displayConfig: { columns: [{ key: "name", header: "Name" }], pagination: false, exportExcel: true, filters: ["search"] } });
    const result = await executeTableWidget(config, {}, ceoAccess, { filters: { search: "Employee" } });
    expect(result.rowCount).toBe(205);
    expect(result.pagination).toBeUndefined();
    expect(vi.mocked(executeReadQueryPlan).mock.calls.map(([plan]) => plan.offset)).toEqual([0, 100, 200]);
    const workbook = XLSX.read(renderDashboardTableExcel(config, result.data));
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1 });
    expect(rows).toHaveLength(206);
    expect(rows[0]).toEqual(["Name"]);
    expect(rows[205]).toEqual(["Employee 204"]);
  });

  it("sorts only enabled visible supported columns and keeps filters on subsequent pages", async () => {
    const config = table({ displayConfig: { columns: [{ key: "name", header: "Name" }, { key: "taxCode", header: "Tax code" }], sorting: true, filters: ["search"] } });
    const result = await executeTableWidget(config, {}, ceoAccess, { page: 2, sort: { field: "name", direction: "asc" }, filters: { search: "Employee" } });
    expect(result.sorting).toEqual({ fields: ["name"], field: "name", direction: "asc" });
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ search: "Employee", offset: 10, orderBy: "name", orderDirection: "asc" }), ceoAccess);
    await expect(executeTableWidget(table(), {}, ceoAccess, { sort: { field: "name", direction: "desc" } })).rejects.toThrow();
    await expect(executeTableWidget(config, {}, ceoAccess, { sort: { field: "taxCode", direction: "asc" } })).rejects.toThrow();
    await expect(executeTableWidget(config, {}, ceoAccess, { sort: { field: "passwordHash", direction: "asc" } })).rejects.toThrow();
  });

  it("rejects disabled filters and converts a boolean filter without turning false into true", async () => {
    await expect(executeTableWidget(table({ displayConfig: { columns: [{ key: "name", header: "Name" }], filters: [] } }), {}, ceoAccess, { filters: { search: "forged" } })).rejects.toThrow();
    await executeTableWidget(table({ queryPlan: { resource: "employee", action: "read" }, displayConfig: { columns: [{ key: "name", header: "Name" }], filters: ["active"] } }), {}, hrAccess, { filters: { active: "false" } });
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ active: false }), hrAccess);
  });

  it("large unpaged tables report the limit and keep filters usable; export rejects rather than truncating", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "customer", action: "read", scopeApplied: true, total: MAX_UNPAGED_TABLE_ROWS + 1, rowCount: 0, results: [] });
    const config = table({ displayConfig: { columns: [{ key: "name", header: "Name" }], pagination: false, exportExcel: true, filters: ["search"] } });
    expect(await executeTableWidget(config, {}, ceoAccess)).toMatchObject({ success: false, error: expect.stringContaining("5.000"), filters: [expect.objectContaining({ key: "search" })] });
    await expect(executeTableWidget(config, {}, ceoAccess, {}, "export")).rejects.toThrow(/5.000/);
  });

  it("Excel stores text as text, including formula-like values, and excludes unconfigured fields", () => {
    const workbook = XLSX.read(renderDashboardTableExcel(table(), [{ name: '=HYPERLINK("https://example.com")', id: "not-exported" }]));
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    expect(sheet.A2.t).toBe("s");
    expect(sheet.A2.f).toBeUndefined();
    expect(sheet.B2).toBeUndefined();
  });

  it("the Excel endpoint rechecks saved capability, permissions, filters and exports all matching rows", async () => {
    vi.mocked(getActor).mockResolvedValue({ userId: ceoAccess.userId, role: "CEO" } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue(ceoAccess);
    const config = table({ displayConfig: { columns: [{ key: "name", header: "Name" }], pagination: true, exportExcel: true, filters: ["search"] } });
    const saved = { id: "d1", slug: "crm", title: "CRM", domain: "crm", widgets: [config], filters: [], isPublished: true, createdAt: new Date(), updatedAt: new Date() };
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue(saved as never);
    const request = (body = { filters: { search: "Employee" } }) => new Request("http://localhost/api/dashboards/crm/tables/w1/export", { method: "POST", body: JSON.stringify(body) });
    const params = { params: Promise.resolve({ slug: "crm", widgetId: "w1" }) };
    const response = await exportTable(request(), params);
    expect(response.status).toBe(200);
    const workbook = XLSX.read(Buffer.from(await response.arrayBuffer()));
    expect(XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]])).toHaveLength(29);
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ search: "Employee", offset: 0, limit: 100 }), ceoAccess);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "dashboard.table.export" }));
    config.displayConfig.exportExcel = false;
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ ...saved, widgets: [config] } as never);
    vi.mocked(executeReadQueryPlan).mockClear();
    expect((await exportTable(request(), params)).status).toBe(403);
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
    config.displayConfig.exportExcel = true;
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ ...saved, widgets: [config] } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue({ ...ceoAccess, role: "SALES", permissions: new Set() });
    expect((await exportTable(request(), params)).status).toBe(403);
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });

  it("validates selected columns and exports their chosen order without hidden or forged fields", async () => {
    const config = table({ displayConfig: { columns: [{ key: "name", header: "Name" }, { key: "id", header: "ID", hidden: true }], columnPicker: true, exportExcel: true, drillDown: false } });
    expect(selectedTableColumns(config).map((column) => column.key)).toEqual(["name"]);
    for (const columns of [[], ["passwordHash"], ["name", "name"]]) expect(() => selectedTableColumns(config, columns)).toThrow();
    expect(() => selectedTableColumns(table(), ["name"])).toThrow();
    const result = await executeTableWidget(config, {}, ceoAccess, { columns: ["id", "name"] }, "export");
    expect(result.columns?.map((column) => column.key)).toEqual(["id", "name"]);
    expect(result.rowLinks).toBeUndefined();
    const view = await executeTableWidget(config, {}, ceoAccess);
    expect(view.rowLinks?.[0]).toBe("/customers/0");
    const workbook = XLSX.read(renderDashboardTableExcel({ ...config, displayConfig: { ...config.displayConfig, columns: result.columns! } }, result.data));
    expect(XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1 })[0]).toEqual(["ID", "Name"]);
  });

  it("links a manager only to native task details they can open and offers the dashboard record for other visible tasks", async () => {
    const access: AiAccessContext = { ...ceoAccess, userId: "manager", role: "MANAGER" };
    vi.mocked(getSubordinateUserIds).mockResolvedValue(["subordinate"]);
    vi.mocked(prisma.task.findMany).mockResolvedValue([{ parentTaskId: "parent-assigned" }] as never);
    const tasks = [
      { id: "assigned", title: "Công việc của nhóm", executorId: "subordinate" },
      { id: "unassigned", title: "Công việc của nhóm khác", managerId: "other-manager" },
      { id: "parent-assigned", title: "Công việc cha có bước được giao", type: "CATEGORY_JOB" },
    ];
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "task", action: "read", scopeApplied: true, total: 3, rowCount: 3, results: tasks });
    const config = table({ queryPlan: { resource: "task", action: "read" }, displayConfig: { columns: [{ key: "title", header: "Công việc" }] } });
    const result = await executeTableWidget(config, {}, access);
    expect(result.rowLinks).toEqual(["/tasks/assigned", null, "/tasks/parent-assigned"]);
    expect(result.rowTargets).toContainEqual({ key: "unassigned" });
    expect(prisma.task.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ parentTaskId: { in: ["parent-assigned"] }, deletedAt: null }),
    }));
  });

  it("rechecks permissions and opens only the fallback record from the filtered table page", async () => {
    const access: AiAccessContext = { ...ceoAccess, allowedDomains: new Set(["system", "finance"]) };
    vi.mocked(getActor).mockResolvedValue({ userId: access.userId, role: "CEO" } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue(access);
    const config = table({ queryPlan: { resource: "payment", action: "read" }, displayConfig: { columns: [{ key: "amount", header: "Số tiền" }], filters: ["period"] } });
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ slug: "finance", domain: "finance", widgets: [config], filters: [] } as never);
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "payment", action: "read", scopeApplied: true, total: 2, rowCount: 2,
      results: [{ id: "other", amount: 100 }, { id: "payment-2", amount: 200 }] });
    const selected = { key: "payment-2", fromDetails: false, table: { filters: { period: "2026-12" } } };
    const response = await getDashboardDetailsAction("finance", "w1", {}, {}, {}, selected);
    expect(response).toMatchObject({ success: true, data: { result: { data: [{ id: "payment-2", amount: 200 }], rowCount: 1 } } });
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ resource: "payment", period: "2026-12" }), access);
    expect((await getDashboardDetailsAction("finance", "w1", {}, {}, {}, { ...selected, key: "not-on-page" })).success).toBe(false);
    vi.mocked(buildAiAccessContext).mockResolvedValue({ ...access, role: "SALES", allowedDomains: new Set(["system"]) });
    vi.mocked(executeReadQueryPlan).mockClear();
    expect((await getDashboardDetailsAction("finance", "w1", {}, {}, {}, selected)).success).toBe(false);
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });

  it("keeps applied table filters when opening a grouped row's source records", async () => {
    vi.mocked(getActor).mockResolvedValue({ userId: ceoAccess.userId, role: "CEO" } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue(ceoAccess);
    const config = table({ queryPlan: { resource: "customer", action: "read", aggregate: { operation: "groupBy", field: "customerType" } },
      displayConfig: { drillDown: false, columns: [{ key: "label", header: "Nhóm" }, { key: "value", header: "Số lượng" }], filters: ["search"] } });
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ slug: "crm", domain: "crm", widgets: [config], filters: [] } as never);
    vi.mocked(executeReadQueryPlan).mockResolvedValueOnce({ resource: "customer", action: "read", scopeApplied: true, total: 1, rowCount: 0, results: [],
      aggregate: { operation: "groupBy", field: "customerType", groups: [{ key: "DOANH_NGHIEP", value: 1 }] } });
    const tableResult = await executeTableWidget(config, {}, ceoAccess, { filters: { search: "Khách mẫu" } });
    expect(tableResult.rowTargets?.[0]?.category).toBe("DOANH_NGHIEP");
    const result = await getDashboardDetailsAction("crm", "w1", {}, {}, { category: "DOANH_NGHIEP", tableFilters: tableResult.filterValues });
    expect(result.success).toBe(true);
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ search: "Khách mẫu", customerType: "DOANH_NGHIEP" }), ceoAccess);
  });

  it("exports a real PDF when Excel is disabled and blocks the PDF endpoint after the flag is removed", async () => {
    vi.mocked(getActor).mockResolvedValue({ userId: ceoAccess.userId, role: "CEO" } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue(ceoAccess);
    const config = table({ displayConfig: { columns: [{ key: "name", header: "Nhân viên" }], exportExcel: false, exportPdf: true, filters: ["search"] } });
    const saved = { id: "d1", slug: "crm", title: "CRM", domain: "crm", widgets: [config], filters: [], isPublished: true, createdAt: new Date(), updatedAt: new Date() };
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue(saved as never);
    const request = () => new Request("http://localhost/api/dashboards/crm/tables/w1/export", { method: "POST", body: JSON.stringify({ format: "pdf", filters: { search: "Employee" } }) });
    const params = { params: Promise.resolve({ slug: "crm", widgetId: "w1" }) };
    const response = await exportTable(request(), params);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    const buffer = Buffer.from(await response.arrayBuffer());
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(buffer.length).toBeGreaterThan(1000);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining('"format":"pdf"') }));
    await expect(executeTableWidget(config, {}, ceoAccess, {}, "export")).rejects.toThrow(/Excel/);
    config.displayConfig.exportPdf = false;
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ ...saved, widgets: [config] } as never);
    vi.mocked(executeReadQueryPlan).mockClear();
    expect((await exportTable(request(), params)).status).toBe(403);
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });
});

describe("Analytical widgets and drill-down", () => {
  const parse = (input: unknown) => DashboardWidgetSchema.parse(input);
  const metric = (options: Record<string, unknown> = {}) => parse({ id: "m1", type: "metric", title: "Revenue", gridSpan: { cols: 4 }, resultMode: "total",
    queryPlan: { resource: "payment", action: "read", period: "2026-01", paymentKind: "PAYMENT", aggregate: { operation: "sum", field: "amount" } }, displayConfig: { comparison: { mode: "previous_period" }, trend: { points: 3 }, drillDown: true }, ...options }) as MetricWidgetConfig;
  const chart = (options: Record<string, unknown> = {}) => parse({ id: "c1", type: "line_chart", title: "Revenue", gridSpan: { cols: 6 }, resultMode: "rows",
    queryPlan: { resource: "payment", action: "read", paymentKind: "PAYMENT" }, displayConfig: { categoryField: "period", series: [{ key: "amount", name: "Revenue" }], drillDown: true }, ...options }) as ChartWidgetConfig;
  const response = (value: number | null) => ({ resource: "payment", action: "read", scopeApplied: true, total: 1, rowCount: 0, results: [], aggregate: { operation: "sum", field: "amount", value } } as any);
  beforeEach(() => vi.resetAllMocks());

  it.each(["bar_chart", "donut_chart", "line_chart", "area_chart", "stacked_bar"])("returns plain category mappings for %s server-to-client props", async type => {
    const config = chart({ type, queryPlan: { resource: "attendance", action: "read", date: "2026-11-07", aggregate: { operation: "groupBy", field: "status" } },
      displayConfig: { categoryField: "status", drillDown: true, series: [
        { key: "count", name: "Employees", valueField: "value" },
        ...(type === "stacked_bar" ? [{ key: "other", name: "Other", valueField: "value" }] : []),
      ] } });
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ ...response(0), resource: "attendance",
      aggregate: { operation: "groupBy", field: "status", groups: [{ key: "DAY_OFF", value: 3 }, { key: "NONE", value: 2 }] } } as any);
    const result = await executeChartWidget(config, {}, ceoAccess);
    expect(Object.getPrototypeOf(result.categoryValues)).toBe(Object.prototype);
    expect(result.categoryValues).toEqual({ DAY_OFF: "DAY_OFF", NONE: "NONE" });
    expect(result.categoryDetails).toBe(true);
    expect(result.data).toMatchObject([{ status: "DAY_OFF", count: 3 }, { status: "NONE", count: 2 }]);
    expect(JSON.parse(JSON.stringify(result)).categoryValues).toEqual(result.categoryValues);
  });

  it("keeps boolean and prototype-named category values without changing the returned object prototype", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ ...response(0), aggregate: { operation: "groupBy", field: "period",
      groups: ["__proto__", "constructor", false].map(key => ({ key, value: 1 })) } } as any);
    const result = await executeChartWidget(chart({ displayConfig: { categoryField: "period", series: [{ key: "amount", name: "Revenue", valueField: "value" }] } }), {}, ceoAccess);
    expect(Object.getPrototypeOf(result.categoryValues)).toBe(Object.prototype);
    expect(Object.hasOwn(result.categoryValues!, "__proto__")).toBe(true);
    expect(result.categoryValues!["__proto__"]).toBe("__proto__");
    expect(result.categoryValues!["constructor"]).toBe("constructor");
    expect(result.categoryValues!["false"]).toBe(false);
  });

  it("accepts Gemini's task deadline alias in widgets and series and keeps same-name employees separate", async () => {
    const plan = { resource: "task", action: "read", aggregate: { operation: "groupBy", field: "workerId" } };
    const displayConfig = { categoryField: "workerId", drillDown: true, series: [
      { key: "total", name: "Tổng việc", valueField: "value", queryPlan: plan },
      { key: "completed", name: "Đã hoàn thành", valueField: "value", queryPlan: { ...plan, taskCompletion: "COMPLETED" } },
      { key: "early", name: "Sớm hạn", valueField: "value", queryPlan: { ...plan, taskCompletion: "EARLY" } },
      { key: "late", name: "Trễ hạn", valueField: "value", queryPlan: { ...plan, isLate: true } },
    ] };
    const normalized = normalizeCanonicalToolCall({ name: "manage_dynamic_dashboard", args: { widgets: JSON.stringify([{
      id: "performance", title: "Hiệu suất", type: "bar_chart", resultMode: "rows", gridSpan: { cols: 12 },
      queryPlan: { ...plan, isLate: false }, displayConfig,
    }]) } });
    const validated = await validateDynamicDashboardInput({
      title: "Hiệu suất", domain: "tasks", widgets: DashboardWidgetsSchema.parse(normalized.args.widgets),
    });
    const config = validated.widgets[0] as ChartWidgetConfig;
    expect(config.queryPlan).toEqual({ ...plan, taskCompletion: "ON_TIME" });
    expect(config.displayConfig.series[3].queryPlan).toEqual({ ...plan, taskCompletion: "LATE" });
    expect(DashboardWidgetSchema.safeParse({ ...config, queryPlan: { ...plan, taskCompletion: "OVERDUE" } }).success).toBe(false);

    const counts = [[10, 7], [6, 5], [4, 1], [2, 4]];
    for (const [left, right] of counts) {
      vi.mocked(executeReadQueryPlan).mockResolvedValueOnce({
        resource: "task", action: "read", scopeApplied: true, total: left + right, rowCount: 0, results: [],
        aggregate: { operation: "groupBy", field: "workerId", groups: [
          { key: "khoa-a", label: "Khoa", value: left }, { key: "khoa-b", label: "Khoa", value: right },
        ] },
      });
    }
    const result = await executeChartWidget(config, {}, ceoAccess);
    expect(buildMultiSeriesChartData(result, config.displayConfig)).toEqual([
      { category: "khoa-a", values: [10, 6, 4, 2] }, { category: "khoa-b", values: [7, 5, 1, 4] },
    ]);
    expect(getChartCategoryLabel(result, "khoa-a")).toBe("Khoa");
    expect(getChartCategoryLabel(result, "khoa-b")).toBe("Khoa");
    const detail = buildDrillDownTable(config, {}, { category: "khoa-b", seriesKey: "late" });
    expect(detail.widget.queryPlan).toMatchObject({ workerId: "khoa-b", taskCompletion: "LATE" });
  });

  it("returns a plain empty category mapping when no chart rows match", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ ...response(0), total: 0, aggregate: undefined });
    const result = await executeChartWidget(chart(), {}, ceoAccess);
    expect(Object.getPrototypeOf(result.categoryValues)).toBe(Object.prototype);
    expect(result.categoryValues).toEqual({}); expect(result.data).toEqual([]);
  });

  it("compares actual periods, keeps source predicates and reuses comparison data in the chronological trend", async () => {
    vi.mocked(executeReadQueryPlan).mockImplementation(async (plan) => response(({ "2026-01": 100, "2025-12": 50, "2025-11": 0 } as Record<string, number>)[String(plan.period)]));
    const result = await executeMetricWidget(metric(), {}, ceoAccess);
    expect(result.comparison).toMatchObject({ previous: 50, difference: 50, percent: 100, label: "2025-12" });
    expect(result.trend).toEqual([{ label: "2025-11", value: 0 }, { label: "2025-12", value: 50 }, { label: "2026-01", value: 100 }]);
    expect(executeReadQueryPlan).toHaveBeenCalledTimes(3);
    for (const [plan, access] of vi.mocked(executeReadQueryPlan).mock.calls) { expect(plan).toMatchObject({ paymentKind: "PAYMENT" }); expect(access).toBe(ceoAccess); }
  });

  it.each([[20, 0, null], [0, 0, 0], [0, 20, -100], [-10, -20, 50], [null, 20, null]])("handles current=%s previous=%s without invented percentages", async (current, previous, percent) => {
    vi.mocked(executeReadQueryPlan).mockResolvedValueOnce(response(current)).mockResolvedValueOnce(response(previous));
    const result = await executeMetricWidget(metric({ displayConfig: { comparison: { mode: "previous_period" } } }), {}, ceoAccess);
    expect(result.comparison?.percent).toBe(percent);
  });

  it("clamps leap-day yearly comparisons and never loses the current metric when analysis fails", async () => {
    const config = metric({ queryPlan: { resource: "attendance", action: "read", date: "2024-02-29", attendanceStatus: "ON_TIME" }, displayConfig: { comparison: { mode: "previous_year" } } });
    vi.mocked(executeReadQueryPlan).mockResolvedValue(response(3));
    await executeMetricWidget(config, {}, ceoAccess);
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ date: "2023-02-28", attendanceStatus: "ON_TIME" }), ceoAccess);
    vi.mocked(executeReadQueryPlan).mockReset().mockResolvedValueOnce(response(3)).mockRejectedValueOnce(new Error("Analysis unavailable"));
    expect(await executeMetricWidget(metric(), {}, ceoAccess)).toMatchObject({ success: true, data: [{ value: 3 }], analysisError: "Analysis unavailable" });
  });

  it("requires real supported temporal filters and does not manufacture all-time history", async () => {
    expect(() => validateAnalyticalWidget(metric({ queryPlan: { resource: "customer", action: "read" } }), "crm")).toThrow();
    expect(() => validateAnalyticalWidget(metric({ queryPlan: { resource: "attendance", action: "read", date: "2026-01-01" } }), "hr")).toThrow();
    vi.mocked(executeReadQueryPlan).mockResolvedValue(response(9));
    const result = await executeMetricWidget(metric({ queryPlan: { resource: "payment", action: "read", period: "all_time" } }), {}, ceoAccess);
    expect(result.data).toEqual([{ value: 9 }]); expect(result.analysisError).toBeTruthy(); expect(result.trend).toBeUndefined();
    expect(executeReadQueryPlan).toHaveBeenCalledTimes(1);
  });

  it("charts fetch every raw page before summing instead of aggregating a sample", async () => {
    vi.mocked(executeReadQueryPlan).mockImplementation(async (raw) => {
      const plan = ReadQueryPlanSchema.parse(raw);
      const results = Array.from({ length: 205 }, () => ({ period: "2026-01", amount: 2 })).slice(plan.offset ?? 0, (plan.offset ?? 0) + plan.limit);
      return { resource: "payment", action: "read", scopeApplied: true, total: 205, rowCount: results.length, results };
    });
    expect((await executeChartWidget(chart(), {}, ceoAccess)).data).toEqual([{ period: "2026-01", amount: 410 }]);
    expect(vi.mocked(executeReadQueryPlan).mock.calls.map(([plan]) => plan.offset)).toEqual([0, 100, 200]);
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ ...response(0), aggregate: undefined, total: 5001 });
    await expect(executeChartWidget(chart(), {}, ceoAccess)).rejects.toThrow();
  });

  it("merges independently scoped series and rejects invalid fields or cross-domain sources", async () => {
    const config = chart({ type: "stacked_bar", queryPlan: { resource: "task", action: "read" }, displayConfig: { categoryField: "period", drillDown: true, series: ["DONE", "IN_PROGRESS"].map((status) => ({ key: status, name: status, valueField: "value", queryPlan: { resource: "task", action: "read", taskStatus: status, aggregate: { operation: "groupBy", field: "period" } } })) } });
    vi.mocked(executeReadQueryPlan).mockImplementation(async (plan) => ({ ...response(0), resource: "task", aggregate: { operation: "groupBy", field: "period", groups: [{ key: "2026-01", value: plan.taskStatus === "DONE" ? 3 : 7 }] } } as any));
    expect((await executeChartWidget(config, {}, ceoAccess)).data).toEqual([{ period: "2026-01", DONE: 3, IN_PROGRESS: 7 }]);
    validateAnalyticalWidget(config, "tasks");
    const invalid = structuredClone(config); invalid.displayConfig.series[1].queryPlan!.resource = "payment";
    expect(() => validateAnalyticalWidget(invalid, "tasks")).toThrow();
    const unknown = chart(); unknown.displayConfig.series[0].valueField = "passwordHash";
    expect(() => validateAnalyticalWidget(unknown, "finance")).toThrow(/passwordHash/);
    const detail = buildDrillDownTable(config, {}, { category: "2026-01", seriesKey: "DONE" });
    expect(detail.widget.queryPlan).toMatchObject({ resource: "task", taskStatus: "DONE", period: "2026-01" });
    expect(detail.widget.queryPlan.aggregate).toBeUndefined();
  });

  it("preserves scoped drill-down predicates, validates categories and generates only local record links", () => {
    const config = chart();
    expect(buildDrillDownTable(config, {}, { category: "2026-01" }).widget.queryPlan).toMatchObject({ period: "2026-01", paymentKind: "PAYMENT" });
    expect(() => buildDrillDownTable(config, {}, { category: { unexpected: true } })).toThrow();
    expect(() => buildDrillDownTable(config, {}, { category: "2026-01", seriesKey: "forged" })).toThrow();
    config.queryPlan.period = "2026-02";
    expect(() => buildDrillDownTable(config, {}, { category: "2026-01" })).toThrow();
    config.displayConfig.drillDown = false;
    expect(() => buildDrillDownTable(config, {})).toThrow();
    expect(recordDetailHref("customer", { id: "a/b" })).toBe("/customers/a%2Fb");
    expect(recordDetailHref("payment", { id: "1" })).toBeNull();
    expect(dashboardDetailHref("revenue", "m1", { period: "2026-01" })).toContain("filters=");
  });

  it("rechecks the saved drill-down flag and account permissions on detail paging", async () => {
    vi.mocked(getActor).mockResolvedValue({ userId: ceoAccess.userId, role: "CEO" } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue(ceoAccess);
    const config = chart({ queryPlan: { resource: "customer", action: "read" }, displayConfig: { categoryField: "customerType", series: [{ key: "value", name: "Customers", valueField: "value", queryPlan: { resource: "customer", action: "read", aggregate: { operation: "groupBy", field: "customerType" } } }], drillDown: true } });
    const saved = { id: "d1", slug: "crm", title: "CRM", domain: "crm", widgets: [config], filters: [], isPublished: true, createdAt: new Date(), updatedAt: new Date() };
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue(saved as never);
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "customer", action: "read", scopeApplied: true, total: 1, rowCount: 1, results: [{ id: "a", name: "Demo" }] });
    expect((await getDashboardDetailsAction("crm", "c1", {}, {}, { category: "DOANH_NGHIEP" })).success).toBe(true);
    expect(executeReadQueryPlan).toHaveBeenLastCalledWith(expect.objectContaining({ customerType: "DOANH_NGHIEP" }), ceoAccess);
    vi.mocked(executeReadQueryPlan).mockClear(); config.displayConfig.drillDown = false;
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ ...saved, widgets: [config] } as never);
    expect((await getDashboardDetailsAction("crm", "c1")).success).toBe(false);
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
    config.displayConfig.drillDown = true;
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ ...saved, widgets: [config] } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue({ ...ceoAccess, role: "SALES", permissions: new Set() });
    expect((await getDashboardDetailsAction("crm", "c1")).success).toBe(false);
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });

  it("preserves omitted metric options and removes only explicitly disabled capabilities", () => {
    const old = metric(); const next = metric({ displayConfig: { trend: false, drillDown: false } });
    expect(preserveDashboardWidgetOptions([next], [old])[0].displayConfig).toMatchObject({ comparison: old.displayConfig.comparison, trend: false, drillDown: false });
  });
});
