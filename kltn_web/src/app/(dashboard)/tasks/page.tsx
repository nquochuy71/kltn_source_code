import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { hasEffectivePermission, canViewAllCustomers } from "@/lib/rbac";
import { scopeUserIds, customerScopeFromIds } from "@/lib/scope";
import { managerEligibleIds } from "@/lib/org";
import { parsePage } from "@/lib/pagination";
import { TaskViewToggle } from "@/modules/tasks/TaskViewToggle";
import { CreateAdHocTaskModal } from "@/modules/tasks/CreateAdHocTaskModal";
import { getAdHocCreateOptions } from "@/modules/tasks/adhoc-service";
import { TaskFilters } from "@/modules/tasks/TaskFilters";
import { TasksTable } from "@/modules/tasks/TasksTable";
import { TaskBoard, type Option } from "@/modules/tasks/TaskBoard";
import { GenerateMonthlyButton } from "@/modules/ops/components/GenerateMonthlyButton";
import {
  buildTaskWhere,
  buildTaskOrderBy,
  mapToBoardTasks,
  BOARD_TASK_SELECT,
  type TaskQueryOptions,
  type BoardTaskRow,
} from "@/modules/tasks/query-util";
import { usesAutomaticTaskStatus } from "@/modules/tasks/kind";
import { isStepComplete } from "@/modules/ops/parent-status";
import type { Prisma, TaskStatus } from "@prisma/client";

export const revalidate = 0; // Live dashboard

type SP = TaskQueryOptions;

const NON_TERMINAL: TaskStatus[] = ["TODO", "IN_PROGRESS", "WAITING_DOCS", "REVIEW", "STUCK"];

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const view: "board" | "table" = sp.view === "table" ? "table" : "board";
  const canManage = await hasEffectivePermission(user.id, "tasks.assign", user.role);
  const ownScopeIds = await scopeUserIds(user.id, user.role);
  const scopeIds = await hasEffectivePermission(user.id, "tasks.view_all", user.role) ? null : ownScopeIds;

  const _now = new Date();
  const _prev = new Date(Date.UTC(_now.getUTCFullYear(), _now.getUTCMonth() - 1, 1));
  const prevMonth = `${_prev.getUTCFullYear()}-${String(_prev.getUTCMonth() + 1).padStart(2, "0")}`;

  const filters = buildTaskWhere(sp, { id: user.id, role: user.role }, scopeIds);

  const canViewAll = await canViewAllCustomers(user.id, user.role);
  const custWhere: Prisma.CustomerWhereInput = canViewAll
    ? { deletedAt: null }
    : { deletedAt: null, ...customerScopeFromIds(ownScopeIds) };

  const [counts, overdue, customers, staff, distinctPeriods, categories, createOptions] = await Promise.all([
    prisma.task.groupBy({ by: ["status"], where: filters, _count: true }),
    prisma.task.count({
      where: { ...filters, status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] }, dueAt: { lt: new Date() } },
    }),
    prisma.customer.findMany({
      where: custWhere,
      orderBy: { name: "asc" },
      take: 500,
      select: { id: true, name: true, fileCode: true },
    }),
    prisma.user.findMany({
      where: { deletedAt: null, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, supervisorId: true },
    }),
    prisma.task.findMany({
      where: { deletedAt: null, period: { not: null } },
      select: { period: true },
      distinct: ["period"],
      orderBy: { period: "desc" },
      take: 10,
    }),
    prisma.taskCategory.findMany({
      where: { active: true },
      orderBy: { order: "asc" },
      select: { id: true, name: true, code: true },
    }),
    getAdHocCreateOptions({ userId: user.id, role: user.role }),
  ]);

  const countMap = Object.fromEntries(counts.map((c) => [c.status, c._count])) as Record<string, number>;
  const total = counts.reduce((s, c) => s + c._count, 0);

  const mgrIds = managerEligibleIds(staff);
  const managers = staff.filter((s) => mgrIds.has(s.id));
  const accessibleStaff = scopeIds !== null ? staff.filter((s) => scopeIds.includes(s.id)) : staff;
  const canFilterAssignee = canManage || accessibleStaff.length > 1;

  const keep: Record<string, string> = {};
  if (sp.q) keep.q = sp.q;
  if (sp.assignee && canFilterAssignee) keep.assignee = sp.assignee;
  if (sp.customer) keep.customer = sp.customer;
  if (sp.due) keep.due = sp.due;
  if (sp.period) keep.period = sp.period;
  if (sp.category) keep.category = sp.category;
  if (sp.from) keep.from = sp.from;
  if (sp.to) keep.to = sp.to;
  if (sp.mine === "1") keep.mine = "1";
  if (sp.sort) keep.sort = sp.sort;
  if (sp.dir) keep.dir = sp.dir;

  return (
    <div className="space-y-4">
      {/* Top Bar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        <div className="flex items-center gap-3">
          <span className="hidden whitespace-nowrap text-xs text-zinc-500 md:inline">
            {total} việc · <span className={overdue > 0 ? "font-semibold text-red-600 dark:text-red-400" : ""}>{overdue} quá hạn</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <TaskViewToggle view={view} />
          {createOptions.canCreate && <CreateAdHocTaskModal
            customers={createOptions.customers}
            staff={createOptions.staff}
            currentUserId={user.id}
            defaultSelf={!createOptions.staff.length}
          />}
          {canManage && <GenerateMonthlyButton defaultPeriod={prevMonth} />}
        </div>
      </div>

      {/* Filter Bar */}
      <TaskFilters
        staff={accessibleStaff}
        customers={customers}
        canManage={canFilterAssignee}
        categories={categories}
        periods={distinctPeriods.map((p) => p.period!).filter(Boolean)}
      />

      {/* Content View */}
      {view === "table" ? (
        <TableView
          sp={sp}
          filters={filters}
          countMap={countMap}
          keep={keep}
          canManage={canManage}
          customers={customers}
          staff={staff}
          managers={managers}
          currentUserId={user.id}
        />
      ) : (
        <BoardView
          filters={filters}
          countMap={countMap}
          customers={customers}
          staff={staff}
          managers={managers}
          canManage={canManage}
          currentUserId={user.id}
        />
      )}
    </div>
  );
}

async function TableView({
  sp,
  filters,
  countMap,
  keep,
  canManage,
  customers,
  staff,
  managers,
  currentUserId,
}: {
  sp: SP;
  filters: Prisma.TaskWhereInput;
  countMap: Record<string, number>;
  keep: Record<string, string>;
  canManage: boolean;
  customers: Option[];
  staff: Option[];
  managers: Option[];
  currentUserId: string;
}) {
  const where: Prisma.TaskWhereInput = { ...filters };
  if (sp.status) where.status = sp.status as TaskStatus;
  const { page, size, skip } = parsePage(sp);
  const orderBy = buildTaskOrderBy(sp);

  const [tasks, total] = await Promise.all([
    prisma.task.findMany({
      where,
      orderBy,
      skip,
      take: size,
      select: {
        id: true,
        title: true,
        type: true,
        period: true,
        phase: true,
        status: true,
        requiresReview: true,
        dueAt: true,
        parentTaskId: true,
        customer: { select: { id: true, name: true, fileCode: true } },
        assignee: { select: { id: true, name: true } },
        parentTask: { select: { id: true, title: true } },
        checklist: { select: { id: true, done: true } },
        children: {
          where: { deletedAt: null },
          select: { id: true, status: true, requiresReview: true },
        },
      },
    }),
    prisma.task.count({ where }),
  ]);

  const rows = tasks.map((t) => {
    const hasChildren = t.children.length > 0;
    let progressLabel = "—";
    let progressPercent = 0;

    if (hasChildren) {
      const totalSteps = t.children.length;
      const doneSteps = t.children.filter(
        isStepComplete,
      ).length;
      progressPercent = Math.round((doneSteps / totalSteps) * 100);
      progressLabel = `${doneSteps}/${totalSteps} bước`;
    } else if (t.checklist.length > 0) {
      const totalCheck = t.checklist.length;
      const doneCheck = t.checklist.filter((c) => c.done).length;
      progressPercent = Math.round((doneCheck / totalCheck) * 100);
      progressLabel = `${doneCheck}/${totalCheck} mục`;
    } else {
      if (t.status === "DONE" || t.status === "SUBMITTED" || t.status === "DELIVERED") {
        progressPercent = 100;
        progressLabel = "100%";
      } else if (t.status === "REVIEW") {
        progressPercent = 80;
        progressLabel = "80%";
      } else if (
        t.status === "IN_PROGRESS" ||
        t.status === "WAITING_DOCS" ||
        t.status === "STUCK"
      ) {
        progressPercent = 40;
        progressLabel = "40%";
      } else {
        progressPercent = 0;
        progressLabel = "0%";
      }
    }

    return {
      id: t.id,
      title: t.title,
      type: t.type,
      period: t.period,
      phase: t.phase,
      status: t.status,
      requiresReview: t.requiresReview,
      dueAt: t.dueAt,
      customer: t.customer,
      assignee: t.assignee,
      progressPercent,
      progressLabel,
      parentTitle: t.parentTask?.title ?? null,
      statusIsAutomatic: usesAutomaticTaskStatus(t.type, t.parentTaskId, hasChildren),
    };
  });

  return (
    <TasksTable
      tasks={rows}
      total={total}
      page={page}
      size={size}
      countMap={countMap}
      activeStatus={sp.status}
      keep={keep}
      canManage={canManage}
      customers={customers}
      staff={staff}
      managers={managers}
      currentUserId={currentUserId}
      sort={sp.sort}
      dir={sp.dir}
    />
  );
}

async function BoardView({
  filters,
  countMap,
  customers,
  staff,
  managers,
  canManage,
  currentUserId,
}: {
  filters: Prisma.TaskWhereInput;
  countMap: Record<string, number>;
  customers: Option[];
  staff: Option[];
  managers: Option[];
  canManage: boolean;
  currentUserId: string;
}) {
  const [active, done, submitted, delivered] = await Promise.all([
    prisma.task.findMany({ where: { ...filters, status: { in: NON_TERMINAL } }, orderBy: { dueAt: "asc" }, select: BOARD_TASK_SELECT }),
    prisma.task.findMany({ where: { ...filters, status: "DONE" }, orderBy: { completedAt: "desc" }, take: 25, select: BOARD_TASK_SELECT }),
    prisma.task.findMany({ where: { ...filters, status: "SUBMITTED" }, orderBy: { completedAt: "desc" }, take: 25, select: BOARD_TASK_SELECT }),
    prisma.task.findMany({ where: { ...filters, status: "DELIVERED" }, orderBy: { completedAt: "desc" }, take: 25, select: BOARD_TASK_SELECT }),
  ]);

  const allItems = [...active, ...done, ...submitted, ...delivered];
  const tasks = await mapToBoardTasks(allItems as BoardTaskRow[]);

  return (
    <TaskBoard
      tasks={tasks}
      counts={countMap}
      customers={customers}
      staff={staff}
      managers={managers}
      canManage={canManage}
      currentUserId={currentUserId}
    />
  );
}
