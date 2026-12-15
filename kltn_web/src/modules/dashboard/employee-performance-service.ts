import { Prisma, type TaskStatus } from "@prisma/client";
import { getEmployeeScopeWhere, getTaskScopeWhere } from "@/lib/access-scope";
import { assertResourcePermission } from "@/lib/access-policy";
import { prisma } from "@/lib/db";
import { assertAiDomainAccess, type AiAccessContext } from "@/modules/ai/permissions";
import { TASK_COMPLETED_STATUSES } from "@/modules/ai/query-readers/task";
import { EMPTY_PERFORMANCE_COUNTS, type EmployeePerformanceCounts, type EmployeePerformanceRow } from "./employee-performance";
import { ALL_TIME_PERIOD } from "./period-options";

const businessDay = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "numeric", day: "numeric",
});

export function countEmployeeTask(counts: EmployeePerformanceCounts, task: {
  status: TaskStatus;
  dueAt: Date | null;
  completedAt: Date | null;
}, now: Date): void {
  counts.total++;
  if (!TASK_COMPLETED_STATUSES.includes(task.status)) {
    counts.unfinished++;
    if (task.dueAt && task.dueAt < now) counts.overdue++;
    return;
  }

  counts.completed++;
  const { dueAt, completedAt } = task;
  if (!dueAt || !completedAt) return;
  if (completedAt > dueAt) counts.late++;
  else if (businessDay.format(completedAt) === businessDay.format(dueAt)) counts.onTime++;
  else counts.early++;
}

export async function loadEmployeePerformance(period: string | undefined, access: AiAccessContext): Promise<EmployeePerformanceRow[]> {
  assertAiDomainAccess(access, "tasks");
  assertResourcePermission(access, "task", "read");

  // Use the organization roster for the same roles that can read all tasks.
  const [taskScope, employeeScope] = await Promise.all([
    getTaskScopeWhere(access),
    access.role === "CEO" || access.role === "MANAGER" ? { deletedAt: null } : getEmployeeScopeWhere(access),
  ]);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const employees = await tx.user.findMany({
      where: employeeScope,
      select: { id: true, name: true, employeeProfile: { select: { code: true } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    const roster = new Map(employees.map(({ id, name, employeeProfile }) => [id, {
      ...EMPTY_PERFORMANCE_COUNTS, employeeId: id, name, code: employeeProfile?.code ?? null,
    }]));
    if (!roster.size) return [];

    const where: Prisma.TaskWhereInput = { AND: [taskScope, {
      period: period && period !== ALL_TIME_PERIOD ? period : undefined,
      OR: [
        { executor: { is: employeeScope } },
        { executorId: null, assignee: { is: employeeScope } },
      ],
    }] };

    // Read only the fields needed for the report, with a consistent snapshot
    // across the roster and batches even when the period covers all history.
    const batchSize = 1000;
    let cursor: string | undefined;
    for (;;) {
      const batch = await tx.task.findMany({
        where: cursor ? { AND: [where, { id: { gt: cursor } }] } : where,
        orderBy: { id: "asc" }, take: batchSize,
        select: { id: true, executorId: true, assigneeId: true, status: true, dueAt: true, completedAt: true },
      });
      for (const task of batch) {
        const employeeId = task.executorId ?? task.assigneeId;
        const row = employeeId ? roster.get(employeeId) : undefined;
        if (row) countEmployeeTask(row, task, now);
      }
      if (batch.length < batchSize) break;
      cursor = batch.at(-1)?.id;
    }
    return [...roster.values()];
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15_000 });
}
