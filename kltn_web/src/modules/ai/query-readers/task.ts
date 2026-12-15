import { TaskStatus, type Prisma } from "@prisma/client";
import { z } from "zod";
import { getTaskScopeWhere } from "@/lib/access-scope";
import { prisma } from "@/lib/db";
import type { AiAccessContext } from "../permissions";
import {
  AI_AGGREGATE_FIELDS,
  assertAggregateField,
  countAggregateResult,
  groupAggregateResult,
  optionalText,
  readBaseFields,
  queryPageArgs,
  type QueryPlanResult,
} from "./shared";

export const TASK_COMPLETION_FILTERS = ["COMPLETED", "EARLY", "ON_TIME", "LATE"] as const;
export const TASK_COMPLETED_STATUSES: TaskStatus[] = [TaskStatus.DONE, TaskStatus.SUBMITTED, TaskStatus.DELIVERED];
export const TASK_COMPLETION_DESCRIPTION = "Chỉ dùng cho task. COMPLETED đếm DONE, SUBMITTED, DELIVERED. EARLY là hoàn thành trước hạn, ON_TIME là hoàn thành trước hoặc đúng hạn, LATE là hoàn thành sau hạn. So completedAt với dueAt, bỏ qua việc thiếu một trong hai mốc khi tính theo hạn.";

export const TaskReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("task"),
  taskStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(TaskStatus).optional(),
  ),
  taskCompletion: z.enum(TASK_COMPLETION_FILTERS).optional(),
  period: optionalText,
  workerId: optionalText,
  assigneeId: optionalText,
  executorId: optionalText,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["title", "status", "dueAt", "createdAt"]).default("createdAt"),
  ),
});

export type TaskReadQueryPlan = z.infer<typeof TaskReadQueryPlanSchema>;

export async function readTasks(
  plan: TaskReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const scope = await getTaskScopeWhere(access);
  const filters: Prisma.TaskWhereInput[] = [];

  if (plan.search) {
    filters.push({
      OR: [
        { title: { contains: plan.search, mode: "insensitive" } },
        { templateCode: { contains: plan.search, mode: "insensitive" } },
        { customer: { name: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  if (plan.taskStatus) filters.push({ status: plan.taskStatus });
  if (plan.taskCompletion) {
    filters.push({ status: { in: TASK_COMPLETED_STATUSES } });
    if (plan.taskCompletion !== "COMPLETED") {
      const operator = { EARLY: "lt", ON_TIME: "lte", LATE: "gt" } as const;
      filters.push({
        dueAt: { not: null },
        completedAt: { not: null, [operator[plan.taskCompletion]]: prisma.task.fields.dueAt },
      });
    }
  }
  if (plan.period) filters.push({ period: plan.period });
  if (plan.assigneeId) filters.push({ assigneeId: plan.assigneeId });
  if (plan.executorId) filters.push({ executorId: plan.executorId });
  if (plan.workerId) filters.push({ OR: [{ executorId: plan.workerId }, { executorId: null, assigneeId: plan.workerId }] });

  const where: Prisma.TaskWhereInput = { AND: [scope, ...filters] };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.task);
  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.task.count({ where }));
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    if (field === "workerId" || field === "assigneeId" || field === "executorId") {
      // Group by IDs, never names: different employees can share the same name.
      // The effective worker follows /work: executor first, then assignee.
      const grouped = await prisma.task.groupBy({
        by: ["executorId", "assigneeId"], where, _count: { _all: true },
      });
      const counts = new Map<string, number>();
      for (const group of grouped) {
        const userId = field === "workerId"
          ? group.executorId ?? group.assigneeId
          : group[field];
        if (userId) counts.set(userId, (counts.get(userId) ?? 0) + group._count._all);
      }
      const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
      const ranked = [...counts.entries()]
        .sort(([idA, valueA], [idB, valueB]) =>
          (plan.orderDirection === "asc" ? valueA - valueB : valueB - valueA) || idA.localeCompare(idB)
        ).slice(0, plan.offset === undefined ? plan.limit : undefined);
      const employees = ranked.length ? await prisma.user.findMany({
        where: { id: { in: ranked.map(([id]) => id) } },
        select: { id: true, name: true },
      }) : [];
      const names = new Map(employees.map((employee) => [employee.id, employee.name]));
      return groupAggregateResult(plan.resource, total, field, ranked.map(([id, value]) => ({
        key: id, label: names.get(id) ?? id, value,
      })));
    }
    const total = await prisma.task.count({ where });
    if (field === "status") {
      const groups = await prisma.task.groupBy({ by: ["status"], where, _count: { _all: true } });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.status,
        value: group._count._all,
      })));
    }
    if (field === "type") {
      const groups = await prisma.task.groupBy({ by: ["type"], where, _count: { _all: true } });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.type,
        value: group._count._all,
      })));
    }
    const groups = await prisma.task.groupBy({ by: ["period"], where, _count: { _all: true } });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.period,
      value: group._count._all,
    })));
  }
  const orderBy: Prisma.TaskOrderByWithRelationInput = {
    [plan.orderBy]: plan.orderDirection,
  };
  const [total, tasks] = await prisma.$transaction([
    prisma.task.count({ where }),
    prisma.task.findMany({
      where,
      ...queryPageArgs(plan, orderBy),
      take: plan.limit,
      select: {
        id: true,
        title: true,
        type: true,
        period: true,
        status: true,
        dueAt: true,
        completedAt: true,
        createdAt: true,
        customer: { select: { id: true, name: true, referenceCode: true } },
        category: { select: { id: true, name: true, code: true } },
        manager: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
        executor: { select: { id: true, name: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: tasks.length,
    results: tasks.map((task) => ({
      ...task,
      customerId: task.customer?.id ?? null,
      customerName: task.customer?.name ?? null,
      customerReferenceCode: task.customer?.referenceCode ?? null,
      categoryId: task.category?.id ?? null,
      categoryName: task.category?.name ?? null,
      categoryCode: task.category?.code ?? null,
      managerId: task.manager?.id ?? null,
      managerName: task.manager?.name ?? null,
      assigneeId: task.assignee?.id ?? null,
      assigneeName: task.assignee?.name ?? null,
      executorId: task.executor?.id ?? null,
      executorName: task.executor?.name ?? null,
      workerId: task.executor?.id ?? task.assignee?.id ?? null,
      workerName: task.executor?.name ?? task.assignee?.name ?? null,
      dueAt: task.dueAt?.toISOString() ?? null,
      completedAt: task.completedAt?.toISOString() ?? null,
      createdAt: task.createdAt.toISOString(),
    })),
  };
}
