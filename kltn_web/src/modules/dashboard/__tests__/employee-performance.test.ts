import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(), employees: vi.fn(), tasks: vi.fn(), employeeScope: vi.fn(), taskScope: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/lib/access-scope", () => ({ getEmployeeScopeWhere: mocks.employeeScope, getTaskScopeWhere: mocks.taskScope }));

import type { AiAccessContext } from "@/modules/ai/permissions";
import { countEmployeeTask, loadEmployeePerformance } from "../employee-performance-service";
import { completionRate, EMPTY_PERFORMANCE_COUNTS } from "../employee-performance";

const manager: AiAccessContext = {
  userId: "manager-test", role: "MANAGER", permissions: new Set(["tasks.view"]),
  allowedDomains: new Set(["tasks"]),
};

describe("employee performance report", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.transaction.mockImplementation((run) => run({ user: { findMany: mocks.employees }, task: { findMany: mocks.tasks } }));
    mocks.taskScope.mockResolvedValue({ deletedAt: null });
  });

  it("assigns one completion category, handles the Vietnam day boundary and keeps overdue within unfinished", () => {
    const counts = { ...EMPTY_PERFORMANCE_COUNTS };
    const deadline = new Date("2026-11-28T16:59:59.999Z");
    const now = new Date("2026-11-29T00:00:00.000Z");
    const beforeDeadlineDay = new Date("2026-11-27T16:59:59.999Z");
    const onDeadlineDay = new Date("2026-11-27T17:00:00.000Z");
    const cases = [
      { status: "DONE", dueAt: deadline, completedAt: beforeDeadlineDay },
      { status: "SUBMITTED", dueAt: deadline, completedAt: onDeadlineDay },
      { status: "DELIVERED", dueAt: deadline, completedAt: deadline },
      { status: "DONE", dueAt: deadline, completedAt: now },
      { status: "DONE", dueAt: onDeadlineDay, completedAt: deadline },
      { status: "DONE", dueAt: null, completedAt: now },
      { status: "DONE", dueAt: deadline, completedAt: null },
      { status: "IN_PROGRESS", dueAt: deadline, completedAt: null },
      { status: "REVIEW", dueAt: now, completedAt: null },
      { status: "TODO", dueAt: null, completedAt: null },
    ] as const;
    for (const task of cases) countEmployeeTask(counts, task, now);
    expect(counts).toEqual({ total: 10, completed: 7, early: 1, onTime: 2, late: 2, overdue: 1, unfinished: 3 });
    expect(completionRate(counts)).toBe(70);
    expect(completionRate(EMPTY_PERFORMANCE_COUNTS)).toBe(0);
  });

  it("uses the real worker ID, falls back to the assignee, and includes employees with no work for the chosen month", async () => {
    mocks.employees.mockResolvedValue([
      { id: "a", name: "Test Employee", employeeProfile: { code: "E01" } },
      { id: "b", name: "Test Employee", employeeProfile: { code: "E02" } },
      { id: "c", name: "Other Employee", employeeProfile: null },
    ]);
    mocks.tasks.mockResolvedValue([
      { id: "1", executorId: "a", assigneeId: "b", status: "DONE", dueAt: null, completedAt: null },
      { id: "2", executorId: null, assigneeId: "b", status: "TODO", dueAt: null, completedAt: null },
    ]);

    const rows = await loadEmployeePerformance("2026-11", manager);
    expect(rows).toMatchObject([
      { employeeId: "a", code: "E01", total: 1, completed: 1 },
      { employeeId: "b", code: "E02", total: 1, unfinished: 1 },
      { employeeId: "c", ...EMPTY_PERFORMANCE_COUNTS },
    ]);
    expect(mocks.tasks).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [
      { deletedAt: null }, { period: "2026-11", OR: [
        { executor: { is: { deletedAt: null } } },
        { executorId: null, assignee: { is: { deletedAt: null } } },
      ] },
    ] } }));

    mocks.tasks.mockResolvedValue([]);
    const emptyMonth = await loadEmployeePerformance("2026-12", manager);
    expect(emptyMonth.every((row) => row.total === 0)).toBe(true);
    expect(mocks.tasks.mock.lastCall?.[0].where.AND[1].period).toBe("2026-12");
    await loadEmployeePerformance("all_time", manager);
    expect(mocks.tasks.mock.lastCall?.[0].where.AND[1].period).toBeUndefined();
  });

  it("checks permissions before querying and respects the employee scope for other roles", async () => {
    await expect(loadEmployeePerformance("all_time", { ...manager, permissions: new Set() })).rejects.toThrow();
    expect(mocks.transaction).not.toHaveBeenCalled();

    const access = { ...manager, role: "ACCOUNTANT" as const };
    const restrictedScope = { deletedAt: null, id: access.userId };
    mocks.employeeScope.mockResolvedValue(restrictedScope);
    mocks.employees.mockResolvedValue([]);
    await expect(loadEmployeePerformance("all_time", access)).resolves.toEqual([]);
    expect(mocks.employees).toHaveBeenCalledWith(expect.objectContaining({ where: restrictedScope }));
    expect(mocks.tasks).not.toHaveBeenCalled();
  });
});
