import type { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ForbiddenError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";
import { loadManagerDashboard } from "../service";
import { exportManagerDashboard } from "../excel-export";
import { Dashboard } from "../components/Dashboard";
import { GET } from "@/app/(dashboard)/work/manager/export/route";
import { NOW } from "./fixtures";

const mocks = vi.hoisted(() => ({
  db: {
    user: { findFirst: vi.fn(), findMany: vi.fn() },
    task: { findMany: vi.fn() },
    taskCategory: { findMany: vi.fn() },
    customer: { findMany: vi.fn() },
    customerService: { findMany: vi.fn() },
    systemSetting: { findMany: vi.fn() },
    leaveRequest: { findMany: vi.fn() },
    taskActivityLog: { findMany: vi.fn(), groupBy: vi.fn() },
    taskReviewSubmission: { findMany: vi.fn() },
    taskRevert: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
  getActor: vi.fn(),
  getSubordinateUserIds: vi.fn(),
  hasEffectivePermission: vi.fn(),
  requirePermission: vi.fn(),
  buildMonthlyTimesheet: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: mocks.db }));
vi.mock("@/lib/actor", () => ({ getActor: mocks.getActor }));
vi.mock("next/navigation", async importOriginal => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/rbac", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/rbac")>(),
  getSubordinateUserIds: mocks.getSubordinateUserIds,
  hasEffectivePermission: mocks.hasEffectivePermission,
  requirePermission: mocks.requirePermission,
}));
vi.mock("@/modules/timekeeping/monthly-timesheet-service", () => ({ buildMonthlyTimesheet: mocks.buildMonthlyTimesheet }));

const manager: Actor = { userId: "manager", role: "MANAGER", roles: ["MANAGER"] };
const department = { id: "dept", name: "Kế toán", code: "DEPT_ACC" };
const people = ["manager", "lead", "worker", "idle", "outsider"].map(id => ({
  id, name: id, role: id === "manager" ? "MANAGER" : "ACCOUNTANT", active: true, deletedAt: null,
  departmentId: "dept", department, employeeProfile: { code: id },
}));
const customer = { id: "client", name: "Khách hàng A", managerId: "manager", assigneeId: "lead", executorId: "worker" };
const base = {
  id: "job", title: "Kỳ 2026-10", parentTaskId: null, type: "CATEGORY_JOB", deletedAt: null,
  status: "TODO", period: "2026-10", phase: null, categoryId: "category", customerId: "client",
  customerServiceId: "service", templateId: null, stageId: null, stage: null, customer,
  managerId: "manager", assigneeId: "lead", executorId: null,
  dueAt: new Date("2026-11-19T12:00:00+07:00"), completedAt: null, createdAt: new Date("2026-10-01"), updatedAt: NOW,
  startedAt: null, pausedAt: null, pausedSeconds: 0, waitStartedAt: null, stuckAt: null, stuckLevel: null,
  actualHours: null, benchmarkHours: null, requiresReview: false, hoursCapped: false,
  adHocAssignmentBatchId: null, meetingInviteId: null, handovers: [], children: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.getActor.mockResolvedValue(manager);
  mocks.db.user.findFirst.mockResolvedValue({ id: "manager" });
  mocks.db.user.findMany.mockImplementation(({ where }) => people.filter(person => !where.id || where.id.in.includes(person.id)));
  mocks.getSubordinateUserIds.mockResolvedValue(["lead", "worker", "idle"]);
  mocks.hasEffectivePermission.mockResolvedValue(false);
  mocks.db.$transaction.mockImplementation((callback: (db: Prisma.TransactionClient) => unknown) => callback(mocks.db as never));
  mocks.db.task.findMany.mockResolvedValue([
    {
      ...base, children: [{ ...base, id: "sop-step", title: "Bước SOP", parentTaskId: "job", type: null,
        executorId: "worker", templateId: "template", stageId: "stage", stage: { name: "Chứng từ" }, phase: 1, benchmarkHours: 2 }],
    },
    {
      ...base, id: "standalone", title: "=phiên họp", type: "ADHOC_JOB", managerId: "manager", assigneeId: "worker",
      customerId: null, customer: null, categoryId: null, customerServiceId: null,
    },
    {
      ...base, id: "outside", title: "Ngoài tuyến", type: "ADHOC_JOB", managerId: "outside-manager", assigneeId: "outsider",
      customerId: null, customer: null, categoryId: null, customerServiceId: null,
    },
  ]);
  mocks.db.taskCategory.findMany.mockResolvedValue([{ id: "category", name: "Kế toán thuế", active: true }]);
  mocks.db.customer.findMany.mockResolvedValue([customer]);
  for (const search of [
    mocks.db.customerService.findMany, mocks.db.systemSetting.findMany, mocks.db.leaveRequest.findMany,
    mocks.db.taskActivityLog.findMany, mocks.db.taskActivityLog.groupBy, mocks.db.taskReviewSubmission.findMany, mocks.db.taskRevert.findMany,
  ]) search.mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

describe("manager dashboard report and export", () => {
  it("keeps the default view focused and puts supporting metrics behind closed details", async () => {
    const data = await loadManagerDashboard(manager, { period: "2026-10" });
    const html = renderToStaticMarkup(createElement(Dashboard, {
      data: { ...data, deltas: { jobs: 0, units: 0, earnedInMonth: 0 } },
    }));
    expect(html).toContain("Tổng đầu việc");
    expect(html).toContain("Việc cần theo dõi");
    expect(html).toContain("Đã xong / Tổng");
    expect(html).toContain("Chi tiết chỉ số");
    expect(html).not.toMatch(/<details\b[^>]*\sopen(?:[\s=>])/);
    expect(html).not.toContain("0 giao tay");
    expect(html).not.toContain("0 chờ duyệt");
    expect(html).not.toContain("Việc bị giới hạn giờ");
    expect(html).not.toContain("So với kỳ ");
  });

  it("counts the SOP step and standalone item once and attributes both to the worker in scope", async () => {
    const data = await loadManagerDashboard(manager, { period: "2026-10", includeIdle: "1" });
    expect(data.jobs).toEqual({ total: 2, sop: 1, adhoc: 1 });
    expect(data.kpis.total).toBe(2);
    expect(data.staffRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "worker", total: 2, sources: { sop: 1, adhoc: 1 } }),
      expect.objectContaining({ id: "lead", total: 0 }),
      expect.objectContaining({ id: "idle", score: null }),
    ]));
    expect(data.staffRows.map(row => row.id)).not.toContain("outsider");
    expect(data.canViewAttendance).toBe(false);
    expect(mocks.buildMonthlyTimesheet).not.toHaveBeenCalled();
  });

  it("uses scoped attendance and writes numbered data and Unicode labels to the workbook", async () => {
    mocks.hasEffectivePermission.mockResolvedValue(true);
    mocks.buildMonthlyTimesheet.mockResolvedValue({ data: { rows: [{ userId: "worker", totalHours: 37.5 }] } });
    const data = await loadManagerDashboard(manager, { period: "2026-10" });
    expect(data.attendance).toBe(37.5);
    expect(mocks.buildMonthlyTimesheet).toHaveBeenCalledWith("2026-10", expect.arrayContaining(["worker"]), mocks.db, NOW);
    const book = XLSX.read(exportManagerDashboard(data), { type: "array" });
    expect(book.SheetNames).toEqual(["Tổng quan", "KPI Nhân sự", "Danh sách Bỏ sót", "Rủi ro Khách hàng"]);
    const totals = XLSX.utils.sheet_to_json(book.Sheets["Tổng quan"], { header: 1 });
    expect(totals).toContainEqual(["Giờ chấm công", 37.5]);
    const staff = XLSX.utils.sheet_to_json(book.Sheets["KPI Nhân sự"], { header: 1 });
    expect(staff).toHaveLength(2);
  });

  it("attributes ad-hoc supervision to the manager and SOP supervision to the lead", async () => {
    const data = await loadManagerDashboard(manager, { period: "2026-10", perspective: "supervisor" });
    expect(data.staffRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "manager", sources: { sop: 0, adhoc: 1 } }),
      expect.objectContaining({ id: "lead", sources: { sop: 1, adhoc: 0 } }),
    ]));
    expect(data.staffRows.map(row => row.id)).not.toContain("worker");
  });

  it("checks the page's permission again at the download entry point", async () => {
    mocks.requirePermission.mockRejectedValue(new ForbiddenError());
    const response = await GET(new Request("http://localhost/work/manager/export?period=2026-10"));
    expect(response.status).toBe(403);
    expect(mocks.requirePermission).toHaveBeenCalledWith("manager", "MANAGER", "tasks.assign");
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects injected workers and department filters outside the manager's scope", async () => {
    await expect(loadManagerDashboard(manager, { workerId: "outsider" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(loadManagerDashboard(manager, { departmentId: "dept" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
  });
});
