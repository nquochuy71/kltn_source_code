import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";

export const PushDeviceSchema = z.object({
  installationId: z.string().uuid(),
  token: z.string().max(256).regex(/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/),
  projectId: z.string().uuid(),
  platform: z.enum(["android", "ios"]),
}).strict();
export const PushInstallationSchema = PushDeviceSchema.pick({ installationId: true });

export function pushConfiguration() {
  const projectId = z.string().uuid().safeParse(process.env.EXPO_PUSH_PROJECT_ID);
  return { enabled: process.env.MOBILE_PUSH_ENABLED === "true" && projectId.success,
    projectId: projectId.success ? projectId.data : null };
}

export async function registerPushDevice(userId: string, sessionId: string, raw: unknown) {
  const input = PushDeviceSchema.parse(raw);
  const config = pushConfiguration();
  if (!config.enabled) throw new AppError("PUSH_NOT_CONFIGURED", "Máy chủ chưa bật thông báo đẩy.", 503);
  if (input.projectId !== config.projectId) throw new AppError("PUSH_PROJECT_MISMATCH", "Ứng dụng chưa đúng cấu hình thông báo.", 422);
  return prisma.$transaction(async tx => {
    // Serialize account switches on an installation/token, and registration against logout.
    for (const key of [`push-install:${input.installationId}`, `push-token:${input.token}`].sort()) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key})::bigint)`;
    }
    await tx.$queryRaw`SELECT id FROM "MobileSession" WHERE id = ${sessionId} FOR UPDATE`;
    const session = await tx.mobileSession.findFirst({ where: { id: sessionId, userId, revokedAt: null,
      expiresAt: { gt: new Date() }, user: { active: true, deletedAt: null } }, select: { id: true } });
    if (!session) throw new AppError("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
    const existing = await tx.mobilePushDevice.findFirst({ where: { installationId: input.installationId,
      token: input.token, userId, sessionId, projectId: input.projectId, platform: input.platform } });
    if (existing) {
      await tx.mobilePushDevice.update({ where: { id: existing.id }, data: { disabledAt: null } });
      return { registered: true };
    }
    // Rebinding creates a new id and cascades old queued deliveries; never send an old account's push to a new binding.
    await tx.mobilePushDevice.deleteMany({ where: { OR: [{ installationId: input.installationId }, { token: input.token }] } });
    await tx.mobilePushDevice.create({ data: { ...input, userId, sessionId } });
    await tx.auditLog.create({ data: { userId, action: "mobile.push.register", entityType: "MobileSession", entityId: sessionId,
      detail: JSON.stringify({ platform: input.platform }) } });
    return { registered: true };
  });
}

export async function unregisterPushDevice(userId: string, sessionId: string, raw: unknown) {
  const { installationId } = PushInstallationSchema.parse(raw);
  await prisma.mobilePushDevice.deleteMany({ where: { installationId, userId, sessionId } });
  return { registered: false };
}
