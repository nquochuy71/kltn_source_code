import { NextRequest } from "next/server";
import { z } from "zod";
import { getMobileAuthUser, mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { hasEffectivePermission, getUserRoles } from "@/lib/rbac";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { scopeUserIds, taskScopeWhere } from "@/lib/scope";
import { getKanbanWorkData, getManagerDashboardData, getMobileJobPage, getMobileWorkCounts, getMyWorkData, getPendingWorkData, getStuckTasksForUser } from "@/modules/ops/service";

const QuerySchema = z.object({
  section: z.enum(["access", "navigation", "mine", "board", "review", "stuck", "manager"]),
  period: z.string().regex(/^(ALL|\d{4}-(0[1-9]|1[0-2]))$/).optional(),
  customerId: z.string().trim().min(1).max(100).optional(),
  q: z.string().trim().max(100).optional(),
  groupBy: z.literal("job").optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const sectionPermissions = {
  mine: "tasks.view", board: "tasks.view", review: "tasks.review",
  stuck: "tasks.stuck", manager: "tasks.assign",
} as const;

export async function OPTIONS() { return mobileOptions(); }

export async function GET(req: NextRequest) {
  try {
    const user = await getMobileAuthUser(req);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!parsed.success) return mobileError("INVALID_INPUT", "Bộ lọc công việc không hợp lệ", 400);
    const { section, period, q, customerId, page, limit, groupBy } = parsed.data;
    const filters = { period, q, customerId };
    const permissionEntries = await Promise.all(Object.entries(sectionPermissions).map(async ([key, permission]) =>
      [key, await hasEffectivePermission(user.id, permission, user.role)] as const,
    ));
    const granted = Object.fromEntries(permissionEntries) as Record<keyof typeof sectionPermissions, boolean>;
    const pendingAccess = { includeOwn: granted.mine, includeToReview: granted.review };
    const access = { ...granted, review: granted.mine || granted.review };
    if (section === "access") return mobileSuccess(access);
    const actor = { userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) };
    if (section === "navigation") {
      const customers = Object.values(access).some(Boolean) ? (async () => {
        const ids = await scopeUserIds(user.id, user.role);
        const tasks = await prisma.task.findMany({
          where: { deletedAt: null, customer: { deletedAt: null }, ...taskScopeWhere(ids, true) },
          distinct: ["customerId"],
          select: { customer: { select: { id: true, name: true } } },
        });
        return tasks.flatMap(task => task.customer ? [task.customer] : []).sort((a, b) => a.name.localeCompare(b.name, "vi"));
      })() : Promise.resolve([]);
      const [counts, choices] = await Promise.all([
        groupBy === "job" ? getMobileWorkCounts(actor, access, pendingAccess, filters, true) : getMobileWorkCounts(actor, access, pendingAccess, filters),
        customers.catch(() => []),
      ]);
      return mobileSuccess({ access, counts, customers: choices });
    }
    if (!access[section]) return mobileError("FORBIDDEN", "Bạn không có quyền xem mục công việc này", 403);

    if (section === "manager") {
      const data = await getManagerDashboardData(actor, period, customerId, q);
      return mobileSuccess({ ...data, userStats: data.userStats.filter(item => item.totalTasks > 0) });
    }
    if (groupBy === "job" && (section === "mine" || section === "board")) {
      return mobileSuccess(await getMobileJobPage(actor, section, filters, page, limit));
    }

    let items: Array<Record<string, unknown>>;
    const serverNow = new Date().toISOString();
    let weekSummary: { total: number; done: number; dueToday: number; review: number } | undefined;
    if (section === "mine") {
      const data = await getMyWorkData(actor, period, undefined, { includeCompleted: true, includeOwnReview: true, personalOnly: true, customerId, q });
      weekSummary = data.weekSummary;
      items = data.tasks.map(task => ({
        id: task.id, title: task.title, status: task.status, period: task.period,
        customerName: task.customerName, categoryName: task.categoryName,
        dueAt: task.dueAt, assigneeName: task.assigneeName,
        completedAt: task.completedAt,
        serverNow, startedAt: task.startedAt, pausedAt: task.pausedAt, pausedSeconds: task.pausedSeconds, waitStartedAt: task.waitStartedAt,
        submittedByMe: task.status === "REVIEW" && task.executorId === user.id,
        checklistCount: { total: task.checklist.length, done: task.checklist.filter(item => item.done).length },
        isLocked: task.isLocked,
      }));
    } else if (section === "board") {
      const data = await getKanbanWorkData(actor, filters);
      items = data.tasks.map(task => ({
        id: task.id, title: task.title, status: task.status, period: task.period,
        customerName: task.customerName, categoryName: task.categoryName,
        dueAt: task.dueAt, assigneeName: task.assigneeName, reviewerName: task.reviewerName,
        completedAt: task.completedAt,
        serverNow, startedAt: task.startedAt, pausedAt: task.pausedAt, pausedSeconds: task.pausedSeconds, waitStartedAt: task.waitStartedAt,
        checklistCount: { total: task.checklist.length, done: task.checklist.filter(item => item.done).length },
        isLocked: task.isLocked,
      }));
    } else if (section === "review") {
      items = await getPendingWorkData(actor, pendingAccess, filters);
    } else {
      const data = await getStuckTasksForUser(user.id, user.role, filters);
      items = data.map(task => ({
        id: task.id, title: task.title, status: task.status, period: task.period,
        customerName: task.customer?.name ?? null, categoryName: task.category?.name ?? null,
        stuckNote: task.stuckNote, stuckLevel: task.stuckLevel, stuckAt: task.stuckAt,
        assigneeId: task.assigneeId, managerId: task.managerId,
        canResolve: user.role === "CEO" || user.role === "MANAGER" ||
          task.managerId === user.id ||
          (task.assigneeId === user.id && Boolean(task.executorId && task.executorId !== user.id)),
        canEscalate: Boolean(task.managerId) && (task.stuckLevel === "REVIEWER" || !task.stuckLevel) &&
          (user.role === "CEO" || user.role === "MANAGER" ||
            task.assigneeId === user.id || task.managerId === user.id),
      }));
    }
    const start = (page - 1) * limit;
    return mobileSuccess({
      items: items.slice(start, start + limit),
      pagination: { page, limit, totalItems: items.length, totalPages: Math.ceil(items.length / limit) },
      ...(weekSummary ? { weekSummary } : {}),
    });
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể tải công việc. Vui lòng thử lại.", 500);
  }
}
