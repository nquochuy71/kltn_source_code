import "server-only";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";

export async function requireMisaActor(permission: "finance.view" | "finance.invoice") {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Chưa đăng nhập.");
  const actor = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true, active: true, deletedAt: true } });
  if (!actor?.active || actor.deletedAt) throw new Error("Tài khoản không còn hoạt động.");
  await requirePermission(actor.id, actor.role, permission);
  return actor;
}
