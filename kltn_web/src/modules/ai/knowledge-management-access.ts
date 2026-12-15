import "server-only";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { hasEffectivePermission } from "@/lib/rbac";

/** Explicit curator permission; never trust the role supplied by the browser/session. */
export async function requireKnowledgeManager(userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, active: true, deletedAt: null },
    select: { id: true, role: true },
  });
  if (!user) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  if (user.role !== "CEO" && !await hasEffectivePermission(user.id, "ai.configure", user.role)) {
    throw new ForbiddenError("Bạn không có quyền quản lý kho tri thức AI.");
  }
  return user;
}
