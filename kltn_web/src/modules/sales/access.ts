import "server-only";
import type { Role, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSubordinateUserIds, hasEffectivePermission, requirePermission } from "@/lib/rbac";
import { ForbiddenError } from "@/lib/errors";

export async function leadScope(userId: string, role: Role): Promise<Prisma.LeadWhereInput> {
  void role;
  if (await hasEffectivePermission(userId, "sales.view_all")) return { deletedAt: null };
  return { deletedAt: null, assigneeId: { in: [userId, ...await getSubordinateUserIds(userId)] } };
}
export async function requireLeadAccess(userId: string, role: Role, permission: string, leadId?: string) {
  await requirePermission(userId, role, permission);
  if (leadId && !await prisma.lead.findFirst({ where: { AND: [{ id: leadId }, await leadScope(userId, role)] }, select: { id: true } })) {
    throw new ForbiddenError("Cơ hội không thuộc phạm vi quản lý");
  }
}
export async function requireLeadAssignment(userId: string, role: Role, target: string | null, previous: string | null) {
  if (target !== previous) {
    await requirePermission(userId, role, "sales.assign");
    if (target && !await hasEffectivePermission(userId, "sales.view_all") && ![userId, ...await getSubordinateUserIds(userId)].includes(target)) throw new ForbiddenError("Không thể phân công ngoài phạm vi quản lý");
  }
}
