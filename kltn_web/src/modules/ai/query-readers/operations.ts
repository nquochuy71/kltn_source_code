import { TaskStatus, type Prisma } from "@prisma/client";
import { z } from "zod";
import { getTaskScopeWhere } from "@/lib/access-scope";
import { prisma } from "@/lib/db";
import { isIsoDate } from "@/modules/timekeeping/work-calendar";
import type { AiAccessContext } from "../permissions";
import {
  AI_AGGREGATE_FIELDS,
  assertAggregateField,
  countAggregateResult,
  groupAggregateResult,
  optionalBoolean,
  optionalText,
  readBaseFields,
  queryPageArgs,
  scalarAggregateResult,
  type QueryPlanResult,
} from "./shared";

const optionalIsoDate = z.preprocess(
  (value) => value === null || value === "" ? undefined : value,
  z.string().refine(isIsoDate, "Ngày truy vấn không hợp lệ, cần dùng YYYY-MM-DD.").optional(),
);

function validateDateRange(
  value: { dateFrom?: string; dateTo?: string },
  context: z.RefinementCtx,
) {
  if (value.dateFrom && value.dateTo && value.dateFrom > value.dateTo) {
    context.addIssue({
      code: "custom",
      path: ["dateTo"],
      message: "Ngày kết thúc không được nhỏ hơn ngày bắt đầu.",
    });
  }
}

function utcDayBounds(date: string) {
  return {
    start: new Date(`${date}T00:00:00.000Z`),
    end: new Date(`${date}T23:59:59.999Z`),
  };
}

export const TaskChecklistReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("task_checklist"),
  taskId: optionalText,
  taskStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(TaskStatus).optional(),
  ),
  done: optionalBoolean,
  isRequired: optionalBoolean,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["order", "title", "done", "isRequired", "dueAt"]).default("order"),
  ),
});

export const TaskTemplateReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("task_template"),
  active: optionalBoolean,
  categoryId: optionalText,
  stageId: optionalText,
  groupCode: optionalText,
  isGate: optionalBoolean,
  requiresReview: optionalBoolean,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["code", "name", "groupCode", "sortOrder", "benchmarkHours", "createdAt"]).default("sortOrder"),
  ),
});

export const TaskRevertReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("task_revert"),
  taskId: optionalText,
  taskStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(TaskStatus).optional(),
  ),
  dateFrom: optionalIsoDate,
  dateTo: optionalIsoDate,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["revertedAt"]).default("revertedAt"),
  ),
}).superRefine(validateDateRange);

export type TaskChecklistReadQueryPlan = z.infer<typeof TaskChecklistReadQueryPlanSchema>;
export type TaskTemplateReadQueryPlan = z.infer<typeof TaskTemplateReadQueryPlanSchema>;
export type TaskRevertReadQueryPlan = z.infer<typeof TaskRevertReadQueryPlanSchema>;

export async function readTaskChecklist(
  plan: TaskChecklistReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const taskScope = await getTaskScopeWhere(access);
  const filters: Prisma.TaskChecklistItemWhereInput[] = [{ task: taskScope }];
  if (plan.taskId) filters.push({ taskId: plan.taskId });
  if (plan.taskStatus) filters.push({ task: { status: plan.taskStatus } });
  if (plan.done !== undefined) filters.push({ done: plan.done });
  if (plan.isRequired !== undefined) filters.push({ isRequired: plan.isRequired });
  if (plan.search) {
    filters.push({
      OR: [
        { title: { contains: plan.search, mode: "insensitive" } },
        { task: { title: { contains: plan.search, mode: "insensitive" } } },
        { task: { customer: { name: { contains: plan.search, mode: "insensitive" } } } },
        { task: { customer: { referenceCode: { contains: plan.search, mode: "insensitive" } } } },
      ],
    });
  }
  const where: Prisma.TaskChecklistItemWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.task_checklist);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.taskChecklistItem.count({ where }));
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.taskChecklistItem.count({ where });
    if (field === "done") {
      const groups = await prisma.taskChecklistItem.groupBy({
        by: ["done"], where, orderBy: { done: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.done,
        value: group._count._all,
      })));
    }
    const groups = await prisma.taskChecklistItem.groupBy({
      by: ["isRequired"], where, orderBy: { isRequired: "asc" }, _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.isRequired,
      value: group._count._all,
    })));
  }

  const [total, items] = await prisma.$transaction([
    prisma.taskChecklistItem.count({ where }),
    prisma.taskChecklistItem.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        title: true,
        isRequired: true,
        done: true,
        order: true,
        dueAt: true,
        catalogItemId: true,
        task: {
          select: {
            id: true,
            title: true,
            status: true,
            period: true,
            dueAt: true,
            customer: { select: { id: true, referenceCode: true, name: true } },
          },
        },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: items.length,
    results: items.map((item) => ({
      id: item.id,
      title: item.title,
      isRequired: item.isRequired,
      done: item.done,
      order: item.order,
      dueAt: item.dueAt?.toISOString() ?? null,
      catalogItemId: item.catalogItemId,
      taskId: item.task.id,
      taskTitle: item.task.title,
      taskStatus: item.task.status,
      taskPeriod: item.task.period,
      taskDueAt: item.task.dueAt?.toISOString() ?? null,
      customerId: item.task.customer?.id ?? null,
      customerReferenceCode: item.task.customer?.referenceCode ?? null,
      customerName: item.task.customer?.name ?? null,
    })),
  };
}

export async function readTaskTemplates(
  plan: TaskTemplateReadQueryPlan,
): Promise<QueryPlanResult> {
  const filters: Prisma.TaskTemplateWhereInput[] = [];
  if (plan.active !== undefined) filters.push({ active: plan.active });
  if (plan.categoryId) filters.push({ categoryId: plan.categoryId });
  if (plan.stageId) filters.push({ stageId: plan.stageId });
  if (plan.groupCode) filters.push({ groupCode: plan.groupCode });
  if (plan.isGate !== undefined) filters.push({ isGate: plan.isGate });
  if (plan.requiresReview !== undefined) filters.push({ requiresReview: plan.requiresReview });
  if (plan.search) {
    filters.push({
      OR: [
        { code: { contains: plan.search, mode: "insensitive" } },
        { name: { contains: plan.search, mode: "insensitive" } },
        { groupCode: { contains: plan.search, mode: "insensitive" } },
        { category: { name: { contains: plan.search, mode: "insensitive" } } },
        { stage: { name: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  const where: Prisma.TaskTemplateWhereInput = filters.length > 0 ? { AND: filters } : {};
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.task_template);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.taskTemplate.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const total = await prisma.taskTemplate.count({ where });
    if (plan.aggregate.operation === "sum") {
      const aggregate = await prisma.taskTemplate.aggregate({ where, _sum: { benchmarkHours: true } });
      return scalarAggregateResult(
        plan.resource,
        total,
        "sum",
        "benchmarkHours",
        aggregate._sum.benchmarkHours,
      );
    }
    const aggregate = await prisma.taskTemplate.aggregate({ where, _avg: { benchmarkHours: true } });
    return scalarAggregateResult(
      plan.resource,
      total,
      "average",
      "benchmarkHours",
      aggregate._avg.benchmarkHours,
    );
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.taskTemplate.count({ where });
    if (field === "active" || field === "isGate" || field === "requiresReview") {
      if (field === "active") {
        const groups = await prisma.taskTemplate.groupBy({
          by: ["active"], where, orderBy: { active: "asc" }, _count: { _all: true },
        });
        return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
          key: group.active,
          value: group._count._all,
        })));
      }
      if (field === "isGate") {
        const groups = await prisma.taskTemplate.groupBy({
          by: ["isGate"], where, orderBy: { isGate: "asc" }, _count: { _all: true },
        });
        return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
          key: group.isGate,
          value: group._count._all,
        })));
      }
      const groups = await prisma.taskTemplate.groupBy({
        by: ["requiresReview"], where, orderBy: { requiresReview: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.requiresReview,
        value: group._count._all,
      })));
    }
    if (field === "categoryId") {
      const groups = await prisma.taskTemplate.groupBy({
        by: ["categoryId"], where, orderBy: { categoryId: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.categoryId,
        value: group._count._all,
      })));
    }
    if (field === "stageId") {
      const groups = await prisma.taskTemplate.groupBy({
        by: ["stageId"], where, orderBy: { stageId: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.stageId,
        value: group._count._all,
      })));
    }
    const groups = await prisma.taskTemplate.groupBy({
      by: ["groupCode"], where, orderBy: { groupCode: "asc" }, _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.groupCode,
      value: group._count._all,
    })));
  }

  const [total, templates] = await prisma.$transaction([
    prisma.taskTemplate.count({ where }),
    prisma.taskTemplate.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        code: true,
        name: true,
        groupCode: true,
        isRequiredDefault: true,
        isGate: true,
        benchmarkHours: true,
        prerequisiteId: true,
        appliesWhen: true,
        sortOrder: true,
        active: true,
        deadlineOffset: true,
        deadlineBase: true,
        performerRole: true,
        requiresReview: true,
        frequencyOverride: true,
        yearlyMonth: true,
        createdAt: true,
        category: { select: { id: true, code: true, name: true } },
        stage: {
          select: {
            id: true,
            name: true,
            order: true,
            frequency: true,
            enforcePrevGate: true,
          },
        },
        checklistTemplates: {
          select: { id: true, title: true, isRequired: true, order: true },
          orderBy: { order: "asc" },
        },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: templates.length,
    results: templates.map((template) => ({
      id: template.id,
      code: template.code,
      name: template.name,
      groupCode: template.groupCode,
      isRequiredDefault: template.isRequiredDefault,
      isGate: template.isGate,
      benchmarkHours: template.benchmarkHours,
      prerequisiteId: template.prerequisiteId,
      appliesWhen: template.appliesWhen,
      sortOrder: template.sortOrder,
      active: template.active,
      deadlineOffset: template.deadlineOffset,
      deadlineBase: template.deadlineBase,
      performerRole: template.performerRole,
      requiresReview: template.requiresReview,
      frequencyOverride: template.frequencyOverride,
      yearlyMonth: template.yearlyMonth,
      categoryId: template.category.id,
      categoryCode: template.category.code,
      categoryName: template.category.name,
      stageId: template.stage.id,
      stageName: template.stage.name,
      stageOrder: template.stage.order,
      stageFrequency: template.stage.frequency,
      stageEnforcePrevGate: template.stage.enforcePrevGate,
      checklist: template.checklistTemplates,
      createdAt: template.createdAt.toISOString(),
    })),
  };
}

export async function readTaskReverts(
  plan: TaskRevertReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const taskScope = await getTaskScopeWhere(access);
  const filters: Prisma.TaskRevertWhereInput[] = [{ task: taskScope }];
  if (plan.taskId) filters.push({ taskId: plan.taskId });
  if (plan.taskStatus) filters.push({ task: { status: plan.taskStatus } });
  if (plan.dateFrom || plan.dateTo) {
    filters.push({
      revertedAt: {
        ...(plan.dateFrom ? { gte: utcDayBounds(plan.dateFrom).start } : {}),
        ...(plan.dateTo ? { lte: utcDayBounds(plan.dateTo).end } : {}),
      },
    });
  }
  if (plan.search) {
    filters.push({
      OR: [
        { revertReason: { contains: plan.search, mode: "insensitive" } },
        { task: { title: { contains: plan.search, mode: "insensitive" } } },
        { task: { customer: { name: { contains: plan.search, mode: "insensitive" } } } },
        { task: { customer: { referenceCode: { contains: plan.search, mode: "insensitive" } } } },
      ],
    });
  }
  const where: Prisma.TaskRevertWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.task_revert);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.taskRevert.count({ where }));
  }
  if (plan.aggregate?.operation === "groupBy") {
    const total = await prisma.taskRevert.count({ where });
    const groups = await prisma.taskRevert.groupBy({
      by: ["revertedById"], where, orderBy: { revertedById: "asc" }, _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, "revertedById", groups.map((group) => ({
      key: group.revertedById,
      value: group._count._all,
    })));
  }

  const [total, reverts] = await prisma.$transaction([
    prisma.taskRevert.count({ where }),
    prisma.taskRevert.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        revertedAt: true,
        revertReason: true,
        revertedById: true,
        task: {
          select: {
            id: true,
            title: true,
            status: true,
            period: true,
            customer: { select: { id: true, referenceCode: true, name: true } },
          },
        },
      },
    }),
  ]);

  const revertedByIds = [...new Set(reverts.flatMap((item) => item.revertedById ? [item.revertedById] : []))];
  const revertedByUsers = revertedByIds.length > 0
    ? await prisma.user.findMany({
      where: { id: { in: revertedByIds }, deletedAt: null },
      select: { id: true, name: true },
    })
    : [];
  const revertedByName = new Map(revertedByUsers.map((user) => [user.id, user.name]));

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: reverts.length,
    results: reverts.map((revert) => ({
      id: revert.id,
      revertedAt: revert.revertedAt.toISOString(),
      revertReason: revert.revertReason,
      revertedById: revert.revertedById,
      revertedByName: revert.revertedById ? revertedByName.get(revert.revertedById) ?? null : null,
      taskId: revert.task.id,
      taskTitle: revert.task.title,
      taskStatus: revert.task.status,
      taskPeriod: revert.task.period,
      customerId: revert.task.customer?.id ?? null,
      customerReferenceCode: revert.task.customer?.referenceCode ?? null,
      customerName: revert.task.customer?.name ?? null,
    })),
  };
}
