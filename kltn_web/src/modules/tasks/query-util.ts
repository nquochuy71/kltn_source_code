import "server-only";
import type { Prisma, Role, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { periodRange } from "@/lib/date-range";
import { taskScopeWhere } from "@/lib/scope";
import { phaseSummaries } from "@/modules/ops/phase-summary";
import { getGateTemplateIds } from "@/modules/ops/gate-config";
import type { BoardTask } from "./TaskBoard";
import { usesAutomaticTaskStatus } from "./kind";

export type TaskQueryOptions = {
  view?: string;
  status?: string;
  mine?: string;
  q?: string;
  assignee?: string;
  customer?: string;
  due?: string;
  period?: string;
  category?: string;
  from?: string;
  to?: string;
  page?: string;
  size?: string;
  sort?: string;
  dir?: string;
};

export function buildTaskOrderBy(sp: TaskQueryOptions): Prisma.TaskOrderByWithRelationInput[] {
  const dir: Prisma.SortOrder = sp.dir === "desc" ? "desc" : "asc";
  switch (sp.sort) {
    case "dueAt":
      return [{ dueAt: dir }, { createdAt: "desc" }];
    case "customer":
      return [{ customer: { name: dir } }, { dueAt: "asc" }];
    case "period":
      return [{ period: dir }, { dueAt: "asc" }];
    case "title":
      return [{ title: dir }, { dueAt: "asc" }];
    case "status":
      return [{ status: dir }, { dueAt: "asc" }];
    case "createdAt":
      return [{ createdAt: dir }];
    default:
      return [{ dueAt: "asc" }, { createdAt: "desc" }];
  }
}

const DAY = 86_400_000;
const VN_OFFSET = 7 * 3_600_000;

export function dueFilter(sp: TaskQueryOptions, now = new Date()): Prisma.TaskWhereInput {
  const vn = new Date(now.getTime() + VN_OFFSET);
  const startToday = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_OFFSET);

  if (sp.due === "today") {
    return { dueAt: { gte: startToday, lt: new Date(startToday.getTime() + DAY) } };
  }
  if (sp.due === "next7") {
    return { dueAt: { gte: startToday, lt: new Date(startToday.getTime() + 8 * DAY) } };
  }
  if (sp.due === "overdue") {
    return { dueAt: { lt: now }, status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] } };
  }
  const period = periodRange(sp.due);
  if (period) return { dueAt: period };

  if (sp.from || sp.to) {
    const range: Prisma.DateTimeFilter = {};
    if (sp.from) range.gte = new Date(`${sp.from}T00:00:00+07:00`);
    if (sp.to) range.lt = new Date(new Date(`${sp.to}T00:00:00+07:00`).getTime() + DAY);
    return { dueAt: range };
  }
  return {};
}

export function buildTaskWhere(
  sp: TaskQueryOptions,
  user: { id: string; role: Role },
  scopeIds: string[] | null,
  now = new Date(),
): Prisma.TaskWhereInput {
  const selAssignees = (sp.assignee ?? "").split(",").filter(Boolean);
  const selCustomers = (sp.customer ?? "").split(",").filter(Boolean);

  const baseWhere: Prisma.TaskWhereInput = {
    deletedAt: null,
    parentTaskId: null,
    AND: [
      {
        OR: [
          { type: null },
          { type: { notIn: ["ANNUAL_FILING", "XUAT_HOA_DON"] } },
        ],
      },
    ],
  };

  if (sp.q) {
    const c = { contains: sp.q, mode: "insensitive" as const };
    baseWhere.OR = [
      { title: c },
      { customer: { is: { name: c } } },
      { customer: { is: { fileCode: c } } },
      { children: { some: { deletedAt: null, OR: [{ templateCode: c }, { title: c }] } } },
    ];
  }

  Object.assign(baseWhere, dueFilter(sp, now));

  if (scopeIds !== null || sp.mine === "1") {
    const ids = sp.mine === "1" ? [user.id] : scopeIds!;
    (baseWhere.AND as Prisma.TaskWhereInput[]).push(taskScopeWhere(ids, true));
  }

  if (sp.period && sp.period !== "ALL") {
    baseWhere.period = sp.period;
  }

  if (sp.category && sp.category !== "ALL") {
    (baseWhere.AND as Prisma.TaskWhereInput[]).push({
      OR: [
        { categoryId: sp.category },
        { category: { is: { code: sp.category } } },
      ],
    });
  }

  const assigneeWhere: Prisma.TaskWhereInput = {};
  if (selAssignees.length) assigneeWhere.assigneeId = { in: selAssignees };

  const customerWhere: Prisma.TaskWhereInput = {};
  if (selCustomers.length) customerWhere.customerId = { in: selCustomers };

  return { ...baseWhere, ...assigneeWhere, ...customerWhere };
}

export const BOARD_TASK_SELECT = {
  id: true,
  title: true,
  type: true,
  period: true,
  status: true,
  requiresReview: true,
  parentTaskId: true,
  dueAt: true,
  completedAt: true,
  phase: true,
  templateCode: true,
  customer: { select: { id: true, name: true, fileCode: true } },
  assignee: { select: { id: true, name: true } },
  parentTask: { select: { id: true, title: true, period: true } },
  children: {
    where: { deletedAt: null, revertedAt: { not: null }, status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] as TaskStatus[] } },
    select: { id: true },
    take: 1,
  },
} satisfies Prisma.TaskSelect;

export type BoardTaskRow = Prisma.TaskGetPayload<{ select: typeof BOARD_TASK_SELECT }>;

export async function mapToBoardTasks(
  rows: BoardTaskRow[],
): Promise<BoardTask[]> {
  const jobIds = rows.map((t) => t.id);

  const [childRows, gateTemplateIds] = await Promise.all([
    jobIds.length
      ? prisma.task.findMany({
          where: { parentTaskId: { in: jobIds }, deletedAt: null },
          select: {
            parentTaskId: true,
            phase: true,
            status: true,
            requiresReview: true,
            isGate: true,
            templateCode: true,
            templateId: true,
            startedAt: true,
          },
        })
      : [],
    getGateTemplateIds(),
  ]);

  const childrenByJob = new Map<string, typeof childRows>();
  for (const c of childRows) {
    if (!c.parentTaskId) continue;
    (childrenByJob.get(c.parentTaskId) ?? childrenByJob.set(c.parentTaskId, []).get(c.parentTaskId)!).push(c);
  }

  return rows.map((t) => ({
    id: t.id,
    title: t.title,
    type: t.type,
    period: t.period ?? null,
    status: t.status,
    requiresReview: t.requiresReview,
    statusIsAutomatic: usesAutomaticTaskStatus(t.type, t.parentTaskId, childrenByJob.has(t.id)),
    dueAt: t.dueAt ? t.dueAt.toISOString() : null,
    customerName: t.customer?.name ?? null,
    fileCode: t.customer?.fileCode ?? null,
    phase: t.phase ?? null,
    assigneeName: t.assignee?.name ?? null,
    reopened: (t.children?.length ?? 0) > 0,
    parentTitle: null,
    templateCode: t.templateCode ?? null,
    phases: phaseSummaries(childrenByJob.get(t.id) ?? [], gateTemplateIds),
  }));
}
