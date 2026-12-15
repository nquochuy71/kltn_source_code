import "server-only";
import type { Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { getSubordinateUserIds, hasEffectivePermission, requirePermission } from "@/lib/rbac";

export async function managerDashboardAccess(actor: Actor) {
  const active = await prisma.user.findFirst({ where: { id: actor.userId, active: true, deletedAt: null }, select: { id: true } });
  if (!active) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  await requirePermission(actor.userId, actor.role, "tasks.assign");
  const [ids, canViewAttendance] = await Promise.all([
    actor.role === "CEO" ? null : getSubordinateUserIds(actor.userId),
    hasEffectivePermission(actor.userId, "hr.attendance"),
  ]);
  return { ids: ids ? [actor.userId, ...ids] : null, canViewAttendance };
}

export type ManagerDashboardAccess = Awaited<ReturnType<typeof managerDashboardAccess>>;
