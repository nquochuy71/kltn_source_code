import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { executeReadQueryPlan, getQueryPlanDomain } from "../query-plan";
import { buildGroundedExportTable } from "../grounded-response";
import { renderAiExport } from "../export-renderer";
import type { AiAccessContext } from "../permissions";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere } from "@/lib/rbac";
import {
  getContractScopeWhere,
  getEmployeeScopeWhere,
  getInvoiceScopeWhere,
  getPaymentScopeWhere,
  getTaskScopeWhere,
} from "@/lib/access-scope";
import { loadCalendarContext } from "@/modules/timekeeping/calendar-service";
import { homNayIso } from "@/lib/date-vn";
import { ATTENDANCE_EXPORT_ROW_LIMIT } from "../attendance-request-filters";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  prisma: {
    customer: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    task: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn(), fields: { dueAt: "task.dueAt" } },
    contract: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    invoice: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn(), fields: { amount: "invoice.amount" } },
    paymentLedger: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    user: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    department: { findMany: vi.fn() },
    timekeepingLog: { findMany: vi.fn() },
    timekeepingAdjustment: { findMany: vi.fn() },
    leaveTypeSetting: { findMany: vi.fn() },
    leaveRequest: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    remoteWorkRequest: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    lead: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    contact: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    serviceCatalog: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    customerService: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    contractServiceItem: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    taskChecklistItem: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    taskTemplate: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    taskRevert: { count: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/rbac", () => ({ getCustomerScopeWhere: vi.fn() }));
vi.mock("@/lib/access-scope", () => ({
  getTaskScopeWhere: vi.fn(),
  getContractScopeWhere: vi.fn(),
  getInvoiceScopeWhere: vi.fn(),
  getPaymentScopeWhere: vi.fn(),
  getEmployeeScopeWhere: vi.fn(),
}));
vi.mock("@/modules/timekeeping/calendar-service", () => ({
  loadCalendarContext: vi.fn(),
}));

function access(
  domain: "sales" | "crm" | "tasks" | "contracts" | "finance" | "hr",
  permission: string,
): AiAccessContext {
  return {
    userId: "haha-user",
    role: "SALES",
    permissions: new Set([permission]),
    allowedDomains: new Set(["system", "knowledge", domain]),
  };
}

describe("safe read QueryPlan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCustomerScopeWhere).mockResolvedValue({ assigneeId: "haha-user" });
    vi.mocked(getTaskScopeWhere).mockResolvedValue({ assigneeId: "haha-user" });
    vi.mocked(getContractScopeWhere).mockResolvedValue({ customer: { assigneeId: "haha-user" } });
    vi.mocked(getInvoiceScopeWhere).mockResolvedValue({ customer: { assigneeId: "haha-user" } });
    vi.mocked(getPaymentScopeWhere).mockResolvedValue({ customer: { assigneeId: "haha-user" } });
    vi.mocked(getEmployeeScopeWhere).mockResolvedValue({ id: "haha-user" });
    vi.mocked(loadCalendarContext).mockResolvedValue({
      settings: [{ effectiveDate: new Date("2000-01-01T00:00:00.000Z"), workingDays: ["T2", "T3", "T4", "T5", "T6", "T7", "CN"], isActive: true }],
      exceptions: [],
    });

    for (const model of [
      prisma.customer,
      prisma.task,
      prisma.contract,
      prisma.invoice,
      prisma.paymentLedger,
      prisma.user,
      prisma.lead,
      prisma.contact,
      prisma.serviceCatalog,
      prisma.customerService,
      prisma.contractServiceItem,
      prisma.taskChecklistItem,
      prisma.taskTemplate,
      prisma.taskRevert,
    ]) {
      vi.mocked(model.count).mockReturnValue({} as never);
      vi.mocked(model.findMany).mockReturnValue({} as never);
    }
    vi.mocked(prisma.$transaction).mockResolvedValue([0, []] as never);
    vi.mocked(prisma.timekeepingLog.findMany).mockResolvedValue([]);
    vi.mocked(prisma.department.findMany).mockResolvedValue([]);
    vi.mocked(prisma.timekeepingAdjustment.findMany).mockResolvedValue([]);
    vi.mocked(prisma.leaveTypeSetting.findMany).mockResolvedValue([]);
    vi.mocked(prisma.leaveRequest.findMany).mockResolvedValue([]);
  });

  it("luôn ghép Customer scope backend vào AND", async () => {
    await executeReadQueryPlan({
      resource: "customer",
      action: "read",
      search: "haha",
      limit: 25,
    }, access("crm", "crm.view"));

    expect(prisma.customer.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { assigneeId: "haha-user" },
          { OR: expect.any(Array) },
        ],
      },
    });
  });

  it.each([
    ["task", "tasks", "tasks.view", getTaskScopeWhere, prisma.task],
    ["contract", "contracts", "contracts.view", getContractScopeWhere, prisma.contract],
    ["invoice", "finance", "finance.view", getInvoiceScopeWhere, prisma.invoice],
    ["payment", "finance", "finance.view", getPaymentScopeWhere, prisma.paymentLedger],
    ["employee", "hr", "hr.view", getEmployeeScopeWhere, prisma.user],
  ] as const)("áp dụng scope backend cho resource %s", async (
    resource,
    domain,
    permission,
    scopeBuilder,
    model,
  ) => {
    await executeReadQueryPlan({ resource, action: "read" }, access(domain, permission));
    expect(scopeBuilder).toHaveBeenCalled();
    expect(model.count).toHaveBeenCalledWith({
      where: { AND: [expect.any(Object)] },
    });
  });

  it("chặn resource nếu chỉ có base permission nhưng thiếu AI domain", async () => {
    await expect(executeReadQueryPlan({
      resource: "contract",
      action: "read",
    }, {
      ...access("crm", "contracts.view"),
      allowedDomains: new Set(["system", "knowledge", "crm"]),
    })).rejects.toThrow(/phân hệ/);

    expect(getContractScopeWhere).not.toHaveBeenCalled();
  });

  it("chặn permission thiếu và giới hạn lớn hơn 100", async () => {
    await expect(executeReadQueryPlan({
      resource: "customer",
      action: "read",
    }, access("crm", "tasks.view"))).rejects.toThrow(/crm\.view/);

    await expect(executeReadQueryPlan({
      resource: "task",
      action: "read",
      limit: 101,
    }, access("tasks", "tasks.view"))).rejects.toThrow(/QueryPlan/);
  });

  it("ánh xạ domain chính xác để audit và kiểm tra quyền", () => {
    expect(getQueryPlanDomain("contract")).toBe("contracts");
    expect(getQueryPlanDomain("invoice")).toBe("finance");
    expect(getQueryPlanDomain("unknown")).toBe("system");
  });

  it("đếm nhân viên bằng aggregate mà không tải danh sách chi tiết", async () => {
    vi.mocked(prisma.user.count).mockResolvedValue(22);

    const result = await executeReadQueryPlan({
      resource: "employee",
      action: "read",
      aggregate: { operation: "count" },
      limit: 100,
    }, access("hr", "hr.view"));

    expect(result).toMatchObject({
      total: 22,
      rowCount: 0,
      results: [],
      aggregate: { operation: "count", value: 22 },
    });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("top số việc theo người thực hiện gộp đúng ID, ưu tiên executor, không đếm việc chưa phân công", async () => {
    vi.mocked(prisma.task.groupBy).mockResolvedValue([
      { executorId: "staff-1", assigneeId: "manager-1", _count: { _all: 4 } },
      { executorId: null, assigneeId: "staff-1", _count: { _all: 3 } },
      { executorId: "staff-2", assigneeId: "manager-1", _count: { _all: 6 } },
      { executorId: "staff-3", assigneeId: "staff-1", _count: { _all: 2 } },
      { executorId: null, assigneeId: null, _count: { _all: 9 } },
    ] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      { id: "staff-1", name: "Nguyễn Minh Châu" },
      { id: "staff-2", name: "Nguyễn Minh Châu" },
    ] as never);
    const result = await executeReadQueryPlan({
      resource: "task", action: "read", period: "2026-10",
      aggregate: { operation: "groupBy", field: "workerId" }, limit: 2,
    }, access("tasks", "tasks.view"));
    expect(result).toMatchObject({ total: 15, aggregate: {
      operation: "groupBy", field: "workerId", groups: [
        { key: "staff-1", label: "Nguyễn Minh Châu", value: 7 },
        { key: "staff-2", label: "Nguyễn Minh Châu", value: 6 },
      ],
    } });
    expect(prisma.task.groupBy).toHaveBeenCalledWith({
      by: ["executorId", "assigneeId"], _count: { _all: true },
      where: { AND: [{ assigneeId: "haha-user" }, { period: "2026-10" }] },
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["staff-1", "staff-2"] } }, select: { id: true, name: true },
    });
    expect(prisma.task.findMany).not.toHaveBeenCalled();
  });

  it.each(["assigneeId", "executorId"])("nhóm %s vẫn giữ đúng vai trò, không trộn người thực hiện/người phụ trách", async (field) => {
    vi.mocked(prisma.task.groupBy).mockResolvedValue([
      { executorId: "staff-1", assigneeId: "manager-1", _count: { _all: 4 } },
      { executorId: null, assigneeId: "staff-1", _count: { _all: 3 } },
    ] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      { id: "staff-1", name: "Nhân viên" }, { id: "manager-1", name: "Quản lý" },
    ] as never);
    const result = await executeReadQueryPlan({
      resource: "task", action: "read", aggregate: { operation: "groupBy", field }, orderDirection: "asc",
    }, access("tasks", "tasks.view"));
    expect(result.aggregate).toMatchObject({ field, groups: field === "assigneeId" ? [
      { key: "staff-1", label: "Nhân viên", value: 3 }, { key: "manager-1", label: "Quản lý", value: 4 },
    ] : [{ key: "staff-1", label: "Nhân viên", value: 4 }] });
  });

  it("không truy vấn hồ sơ nhân viên nếu không có nhóm công việc", async () => {
    vi.mocked(prisma.task.groupBy).mockResolvedValue([]);
    const result = await executeReadQueryPlan({
      resource: "task", action: "read", aggregate: { operation: "groupBy", field: "workerId" }, limit: 10,
    }, access("tasks", "tasks.view"));
    expect(result.aggregate).toMatchObject({ groups: [] });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("đếm đúng nhân viên chưa chấm công hôm nay từ trạng thái nghiệp vụ đã suy ra", async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      {
        id: "employee-1",
        name: "Nhân viên Một",
        department: { id: "dept-1", name: "Kế toán" },
        employeeProfile: { code: "NV001" },
      },
      {
        id: "employee-2",
        name: "Nhân viên Hai",
        department: { id: "dept-1", name: "Kế toán" },
        employeeProfile: { code: "NV002" },
      },
    ] as never);
    vi.mocked(prisma.timekeepingLog.findMany).mockResolvedValue([{
      userId: "employee-1",
      date: homNayIso(),
      checkInTime: new Date(),
      checkOutTime: null,
      autoCheckIn: false,
      isLate: false,
      isEarlyLeave: false,
      isFlaggedLocation: false,
      workHours: 0,
    }] as never);

    const result = await executeReadQueryPlan({
      resource: "attendance",
      action: "read",
      attendanceStatus: "NOT_CHECKED_IN",
      aggregate: { operation: "count" },
    }, access("hr", "hr.attendance"));

    expect(result.aggregate).toEqual({ operation: "count", value: 1 });
    expect(getEmployeeScopeWhere).toHaveBeenCalled();
  });

  it("returns NEEDS_REVIEW when an employee checks out early", async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValue([{
      id: "employee-1",
      name: "Nguyễn Văn An",
      department: { id: "dept-1", name: "Vận hành" },
      employeeProfile: { code: "NV001" },
    }] as never);
    vi.mocked(prisma.timekeepingLog.findMany).mockResolvedValue([{
      userId: "employee-1",
      date: "2026-09-29",
      checkInTime: new Date("2026-09-28T19:53:11.895Z"),
      checkOutTime: new Date("2026-09-28T19:53:36.086Z"),
      autoCheckIn: false,
      isLate: false,
      isEarlyLeave: true,
      isFlaggedLocation: false,
      workHours: 0,
    }] as never);

    const result = await executeReadQueryPlan({
      resource: "attendance",
      action: "read",
      date: "2026-09-29",
    }, access("hr", "hr.attendance"));

    expect(result.results).toEqual([
      expect.objectContaining({
        employeeName: "Nguyễn Văn An",
        status: "NEEDS_REVIEW",
        isEarlyLeave: true,
        workMode: "OFFICE",
        source: "WEB",
        issues: ["EARLY_LEAVE"],
      }),
    ]);
  });

  it("giới hạn dữ liệu tháng theo phòng được xác thực và giữ đủ ngày khi xuất", async () => {
    vi.mocked(prisma.department.findMany).mockResolvedValue([
      { id: "accounting", name: "Phòng Kế toán", code: "DEPT_ACC" },
      { id: "hr", name: "Phòng Nhân sự", code: "HR" },
    ] as never);
    const employees = Array.from({ length: 4 }, (_, index) => ({
      id: `employee-${index}`, name: `Nhân viên ${index}`, department: { id: "accounting", name: "Phòng Kế toán" },
      employeeProfile: { code: `NV${index}` },
    }));
    vi.mocked(prisma.user.findMany).mockResolvedValue(employees as never);
    vi.mocked(prisma.timekeepingLog.findMany).mockResolvedValue([{
      userId: "employee-0", date: "2026-12-02", checkInTime: new Date("2026-12-02T01:00:00Z"),
      checkOutTime: new Date("2026-12-02T10:00:00Z"), workHours: 8,
    }] as never);

    const result = await executeReadQueryPlan({
      resource: "attendance", action: "read", period: "2026-12", department: "ke toan", limit: ATTENDANCE_EXPORT_ROW_LIMIT,
    }, access("hr", "hr.attendance"));

    expect(prisma.department.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { users: { some: { AND: expect.arrayContaining([{ id: "haha-user" }]) } } },
    }));
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: expect.arrayContaining([{ id: "haha-user" }, { departmentId: "accounting" }]) },
    }));
    expect(prisma.timekeepingLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: { in: employees.map(({ id }) => id) }, date: { gte: "2026-12-01", lte: "2026-12-31" } },
    }));
    expect(result.total).toBe(124);
    expect(result.rowCount).toBe(124);
    expect(result.results).toContainEqual(expect.objectContaining({ userId: "employee-0", date: "2026-12-02", workHours: 8 }));
    expect(result.results).toContainEqual(expect.objectContaining({ userId: "employee-0", date: "2026-12-03", workHours: 0 }));
    const table = buildGroundedExportTable(result)!;
    const file = await renderAiExport("xlsx", { title: table.title, blocks: [{ kind: "table", headers: table.headers, rows: table.rows }] });
    const workbook = XLSX.read(file, { type: "buffer" });
    const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1 });
    const departmentColumn = rows[0].indexOf("Phòng ban");
    expect(rows).toHaveLength(125);
    expect(new Set(rows.slice(1).map(row => row[departmentColumn]))).toEqual(new Set(["Phòng Kế toán"]));
  });

  it("báo phòng ban không tồn tại trước khi truy vấn dữ liệu chấm công", async () => {
    vi.mocked(prisma.department.findMany).mockResolvedValue([{ id: "accounting", name: "Phòng Kế toán", code: "DEPT_ACC" }] as never);
    await expect(executeReadQueryPlan({ resource: "attendance", action: "read", department: "IT", period: "2026-12" },
      access("hr", "hr.attendance"))).rejects.toThrow("Không tìm thấy phòng ban “IT”");
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.timekeepingLog.findMany).not.toHaveBeenCalled();
  });

  it("áp dụng scope nhân viên khi đọc đơn nghỉ phép", async () => {
    vi.mocked(prisma.leaveRequest.count).mockResolvedValue(3);

    const result = await executeReadQueryPlan({
      resource: "leave_request",
      action: "read",
      leaveStatus: "PENDING",
      aggregate: { operation: "count" },
    }, access("hr", "hr.view"));

    expect(result.aggregate).toEqual({ operation: "count", value: 3 });
    expect(prisma.leaveRequest.count).toHaveBeenCalledWith({
      where: { AND: expect.arrayContaining([{ user: { id: "haha-user" } }, { status: "PENDING" }]) },
    });
  });

  it("yêu cầu quyền chấm công khi đọc đơn làm việc từ xa", async () => {
    await expect(executeReadQueryPlan({
      resource: "remote_work_request",
      action: "read",
    }, access("hr", "hr.view"))).rejects.toThrow(/hr\.attendance/);
  });

  it("đọc lead bằng quyền sales mà không mở quyền CRM", async () => {
    vi.mocked(prisma.lead.count).mockResolvedValue(4);

    const result = await executeReadQueryPlan({
      resource: "lead",
      action: "read",
      leadStatus: "NEW",
      aggregate: { operation: "count" },
    }, access("sales", "sales.view"));

    expect(result.aggregate).toEqual({ operation: "count", value: 4 });
    expect(prisma.lead.count).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null }, { status: "NEW" }] },
    });
  });

  it("ghép customer scope khi đọc người liên hệ", async () => {
    vi.mocked(prisma.contact.count).mockResolvedValue(2);

    await executeReadQueryPlan({
      resource: "contact",
      action: "read",
      isPrimary: true,
      aggregate: { operation: "count" },
    }, access("crm", "crm.view"));

    expect(prisma.contact.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { deletedAt: null },
          { customer: { assigneeId: "haha-user" } },
          { isPrimary: true },
        ],
      },
    });
  });

  it("ghép customer scope và trạng thái tài liệu khi đọc onboarding", async () => {
    vi.mocked(prisma.customer.count).mockResolvedValue(3);

    await executeReadQueryPlan({
      resource: "customer_onboarding",
      action: "read",
      documentStatus: "MISSING",
      requiredOnly: true,
      aggregate: { operation: "count" },
    }, access("crm", "crm.view"));

    expect(prisma.customer.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { assigneeId: "haha-user" },
          { onboardingDocuments: { some: { status: "MISSING", required: true } } },
        ],
      },
    });
  });

  it("trả đồng thời thống kê trạng thái và tên khách hàng khi dùng summaryOnly", async () => {
    vi.mocked(prisma.$transaction).mockResolvedValue([
      2,
      [
        { onboardingStatus: "PENDING", _count: { _all: 1 } },
        { onboardingStatus: "ACTIVE", _count: { _all: 1 } },
      ],
      [
        {
          id: "customer-1",
          referenceCode: "KH001",
          name: "Công ty Một",
          taxCode: "0101",
          customerType: "DOANH_NGHIEP",
          onboardingStatus: "PENDING",
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        },
        {
          id: "customer-2",
          referenceCode: "KH002",
          name: "Công ty Hai",
          taxCode: "0102",
          customerType: "DOANH_NGHIEP",
          onboardingStatus: "ACTIVE",
          createdAt: new Date("2026-01-02T00:00:00.000Z"),
        },
      ],
    ] as never);

    const result = await executeReadQueryPlan({
      resource: "customer_onboarding",
      action: "read",
      summaryOnly: true,
      limit: 100,
    }, access("crm", "crm.view"));

    expect(result.breakdown).toEqual({
      field: "onboardingStatus",
      groups: [
        { key: "PENDING", value: 1 },
        { key: "ACTIVE", value: 1 },
      ],
    });
    expect(result.results).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Công ty Một", onboardingStatus: "PENDING" }),
      expect.objectContaining({ name: "Công ty Hai", onboardingStatus: "ACTIVE" }),
    ]));
  });

  it("đọc danh mục dịch vụ bằng quyền sales mà không trả dữ liệu giá vốn", async () => {
    vi.mocked(prisma.serviceCatalog.count).mockResolvedValue(5);

    const result = await executeReadQueryPlan({
      resource: "service_catalog",
      action: "read",
      active: true,
      aggregate: { operation: "count" },
    }, access("sales", "sales.view"));

    expect(result.aggregate).toEqual({ operation: "count", value: 5 });
    expect(prisma.serviceCatalog.count).toHaveBeenCalledWith({
      where: { AND: [{ active: true }] },
    });
  });

  it("ghép customer scope khi đọc dịch vụ khách hàng", async () => {
    vi.mocked(prisma.customerService.count).mockResolvedValue(2);

    await executeReadQueryPlan({
      resource: "customer_service",
      action: "read",
      customerServiceStatus: "ACTIVE",
      aggregate: { operation: "count" },
    }, access("crm", "crm.view"));

    expect(prisma.customerService.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { customer: { assigneeId: "haha-user" } },
          { status: "ACTIVE" },
        ],
      },
    });
  });

  it("ghép contract scope khi đọc hạng mục dịch vụ hợp đồng", async () => {
    vi.mocked(prisma.contractServiceItem.count).mockResolvedValue(3);

    await executeReadQueryPlan({
      resource: "contract_service_item",
      action: "read",
      contractStatus: "ACTIVE",
      aggregate: { operation: "count" },
    }, access("contracts", "contracts.view"));

    expect(prisma.contractServiceItem.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { contract: { customer: { assigneeId: "haha-user" } } },
          { contract: { status: "ACTIVE" } },
        ],
      },
    });
  });

  it("ghép task scope khi đọc checklist chưa hoàn thành", async () => {
    vi.mocked(prisma.taskChecklistItem.count).mockResolvedValue(2);

    await executeReadQueryPlan({
      resource: "task_checklist",
      action: "read",
      done: false,
      aggregate: { operation: "count" },
    }, access("tasks", "tasks.view"));

    expect(prisma.taskChecklistItem.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { task: { assigneeId: "haha-user" } },
          { done: false },
        ],
      },
    });
  });

  it("đọc đầu việc chuẩn bằng quyền tasks.view", async () => {
    vi.mocked(prisma.taskTemplate.count).mockResolvedValue(7);

    const result = await executeReadQueryPlan({
      resource: "task_template",
      action: "read",
      active: true,
      aggregate: { operation: "count" },
    }, access("tasks", "tasks.view"));

    expect(result.aggregate).toEqual({ operation: "count", value: 7 });
    expect(prisma.taskTemplate.count).toHaveBeenCalledWith({
      where: { AND: [{ active: true }] },
    });
  });

  it("ghép task scope khi đọc lịch sử trả việc", async () => {
    vi.mocked(prisma.taskRevert.count).mockResolvedValue(1);

    await executeReadQueryPlan({
      resource: "task_revert",
      action: "read",
      aggregate: { operation: "count" },
    }, access("tasks", "tasks.view"));

    expect(prisma.taskRevert.count).toHaveBeenCalledWith({
      where: { AND: [{ task: { assigneeId: "haha-user" } }] },
    });
  });

  it("tính tổng hóa đơn trong database và giữ nguyên contract kết quả cũ", async () => {
    vi.mocked(prisma.invoice.count).mockResolvedValue(2);
    vi.mocked(prisma.invoice.aggregate).mockResolvedValue({
      _sum: { amount: 3_000_000n },
    } as never);

    const result = await executeReadQueryPlan({
      resource: "invoice",
      action: "read",
      aggregate: { operation: "sum", field: "amount" },
    }, access("finance", "finance.view"));

    expect(result).toMatchObject({
      total: 2,
      rowCount: 0,
      results: [],
      aggregate: { operation: "sum", field: "amount", value: 3_000_000 },
    });
    expect(prisma.invoice.findMany).not.toHaveBeenCalled();
  });

  it("keeps saved overdue dashboards working through a derived query with access scope", async () => {
    vi.mocked(prisma.invoice.count).mockResolvedValue(2);
    vi.mocked(getInvoiceScopeWhere).mockResolvedValue({ customerId: "allowed" });
    await executeReadQueryPlan({ resource: "invoice", action: "read", invoiceStatus: "OVERDUE", aggregate: { operation: "count" } }, access("finance", "finance.view"));
    expect(prisma.invoice.count).toHaveBeenCalledWith({ where: { AND: [
      { customerId: "allowed" }, { AND: [expect.objectContaining({ status: "POSTED", paidAmount: { lt: "invoice.amount" } })] },
    ] } });
  });

  it("tính công nợ còn lại từ tổng hóa đơn trừ tổng đã thanh toán", async () => {
    vi.mocked(prisma.invoice.count).mockResolvedValue(2);
    vi.mocked(prisma.invoice.aggregate).mockResolvedValue({
      _sum: { amount: 3_000_000n, paidAmount: 1_200_000n },
    } as never);

    const result = await executeReadQueryPlan({
      resource: "invoice",
      action: "read",
      aggregate: { operation: "sum", field: "remainingAmount" },
    }, access("finance", "finance.view"));

    expect(result.aggregate).toEqual({
      operation: "sum",
      field: "remainingAmount",
      value: 1_800_000,
    });
  });

  it("passes paging to Prisma with stable ordering while preserving the scoped count", async () => {
    const result = await executeReadQueryPlan({ resource: "customer", action: "read", limit: 10, offset: 10, search: "Demo" }, access("crm", "crm.view"));
    expect(prisma.customer.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 10, take: 10, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      where: { AND: [{ assigneeId: "haha-user" }, { OR: expect.any(Array) }] },
    }));
    expect(result.total).toBe(0);
  });

  it("pages derived attendance after filtering and returns the filtered total", async () => {
    const employees = Array.from({ length: 29 }, (_, index) => ({ id: `employee-${index}`, name: "Same name", department: { id: "dep-a", name: "Accounting" }, employeeProfile: { code: String(index) } }));
    vi.mocked(prisma.user.findMany).mockResolvedValue(employees as never);
    const first = await executeReadQueryPlan({ resource: "attendance", action: "read", date: "2099-01-05", attendanceStatus: "NOT_DUE", departmentId: "dep-a", search: "Same", offset: 0, limit: 10 }, access("hr", "hr.attendance"));
    const second = await executeReadQueryPlan({ resource: "attendance", action: "read", date: "2099-01-05", attendanceStatus: "NOT_DUE", departmentId: "dep-a", search: "Same", offset: 10, limit: 10 }, access("hr", "hr.attendance"));
    expect(first.total).toBe(29);
    expect(second.total).toBe(29);
    expect(new Set([...first.results, ...second.results].map((row) => (row as { userId: string }).userId)).size).toBe(20);
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [
      { id: "haha-user" }, expect.objectContaining({ active: true, deletedAt: null }), { departmentId: "dep-a" }, { OR: expect.any(Array) },
    ] } }));
    const empty = await executeReadQueryPlan({ resource: "attendance", action: "read", date: "2099-01-05", attendanceStatus: "LATE", offset: 0, limit: 10 }, access("hr", "hr.attendance"));
    expect(empty).toMatchObject({ total: 0, rowCount: 0, results: [] });
  });

  it("paginates group results using group count rather than underlying record count", async () => {
    vi.mocked(prisma.customer.count).mockResolvedValue(90);
    vi.mocked(prisma.customer.groupBy).mockResolvedValue([
      { customerType: "HO_KINH_DOANH", _count: { _all: 20 } },
      { customerType: "DOANH_NGHIEP", _count: { _all: 70 } },
    ] as never);
    const result = await executeReadQueryPlan({ resource: "customer", action: "read", aggregate: { operation: "groupBy", field: "customerType" }, offset: 1, limit: 1, orderDirection: "asc" }, access("crm", "crm.view"));
    expect(result).toMatchObject({ total: 90, paginationTotal: 2, aggregate: { operation: "groupBy", groups: [{ key: "HO_KINH_DOANH", value: 20 }] } });
    const sorted = await executeReadQueryPlan({ resource: "customer", action: "read", aggregate: { operation: "groupBy", field: "customerType" }, offset: 0, limit: 1, groupSort: "value", orderDirection: "desc" }, access("crm", "crm.view"));
    expect(sorted.aggregate).toMatchObject({ groups: [{ key: "DOANH_NGHIEP", value: 70 }] });
  });

  it("intersects worker drill-down with existing task access scope and effective-worker semantics", async () => {
    vi.mocked(prisma.task.count).mockResolvedValue(0);
    vi.mocked(prisma.task.findMany).mockResolvedValue([]);
    await executeReadQueryPlan({ resource: "task", action: "read", workerId: "worker-a", taskStatus: "DONE" }, access("tasks", "tasks.view"));
    expect(prisma.task.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [
      { assigneeId: "haha-user" }, { status: "DONE" }, { OR: [{ executorId: "worker-a" }, { executorId: null, assigneeId: "worker-a" }] },
    ] } }));
  });

  it.each([
    ["COMPLETED", undefined], ["EARLY", "lt"], ["ON_TIME", "lte"], ["LATE", "gt"],
  ])("filters %s work by completion state and deadline within the existing task scope", async (taskCompletion, operator) => {
    vi.mocked(prisma.task.groupBy).mockResolvedValue([]);
    await executeReadQueryPlan({
      resource: "task", action: "read", period: "2026-11", taskCompletion,
      aggregate: { operation: "groupBy", field: "workerId" },
    }, access("tasks", "tasks.view"));

    expect(prisma.task.groupBy).toHaveBeenCalledWith({
      by: ["executorId", "assigneeId"], _count: { _all: true }, where: { AND: [
        { assigneeId: "haha-user" },
        { status: { in: ["DONE", "SUBMITTED", "DELIVERED"] } },
        ...(operator ? [{ dueAt: { not: null }, completedAt: { not: null, [operator]: prisma.task.fields.dueAt } }] : []),
        { period: "2026-11" },
      ] },
    });
  });

  it("attendance work-mode counts use derived rows and preserve scope instead of counting all employees", async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "haha-user", name: "Demo", department: null, employeeProfile: { code: "NV1" } }] as never);
    for (const mock of [prisma.timekeepingLog.findMany, prisma.leaveRequest.findMany, prisma.leaveTypeSetting.findMany, prisma.timekeepingAdjustment.findMany]) vi.mocked(mock).mockResolvedValue([]);
    const result = await executeReadQueryPlan({ resource: "attendance", action: "read", date: "2099-01-05", workMode: "NONE", aggregate: { operation: "count" } }, access("hr", "hr.attendance"));
    expect(result.aggregate).toMatchObject({ operation: "count", value: 1 });
    expect(prisma.user.count).not.toHaveBeenCalled();
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: expect.arrayContaining([{ id: "haha-user" }]) } }));
    expect((await executeReadQueryPlan({ resource: "attendance", action: "read", date: "2099-01-05", workMode: "WFH", aggregate: { operation: "count" } }, access("hr", "hr.attendance"))).aggregate).toMatchObject({ value: 0 });
  });

  it("keeps all ranked workers for table paging while retaining chart top-N behavior", async () => {
    vi.mocked(prisma.task.count).mockResolvedValue(100);
    vi.mocked(prisma.task.groupBy).mockResolvedValue(Array.from({ length: 12 }, (_, index) => ({ executorId: `worker-${index}`, assigneeId: null, _count: { _all: 1 } })) as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue(Array.from({ length: 12 }, (_, index) => ({ id: `worker-${index}`, name: `Worker ${index}` })) as never);
    const query = { resource: "task", action: "read", aggregate: { operation: "groupBy", field: "workerId" }, limit: 10, orderDirection: "desc" };
    const chart = await executeReadQueryPlan(query, access("tasks", "tasks.view"));
    const page = await executeReadQueryPlan({ ...query, offset: 10 }, access("tasks", "tasks.view"));
    expect(chart.aggregate?.operation === "groupBy" && chart.aggregate.groups).toHaveLength(10);
    expect(page.paginationTotal).toBe(12);
    expect(page.aggregate?.operation === "groupBy" && page.aggregate.groups).toHaveLength(2);
  });
});
