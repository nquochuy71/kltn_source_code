import type { Role } from "@prisma/client";
import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { hasEffectivePermission } from "@/lib/rbac";

export async function requireActiveGoogleUser() {
  const actor = await getActor();
  if (!actor) throw new ForbiddenError("Vui lòng đăng nhập để kết nối Google.");

  const user = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { id: true, role: true },
  });
  if (!user) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  return user;
}

export async function canConfigureGoogle(userId: string, role: Role) {
  return role === "CEO" || await hasEffectivePermission(userId, "settings.integrations", role);
}

export async function requireGoogleConfigurator() {
  const user = await requireActiveGoogleUser();
  if (!await canConfigureGoogle(user.id, user.role)) {
    throw new ForbiddenError("Bạn không có quyền cấu hình tích hợp Google.");
  }
  return user;
}
