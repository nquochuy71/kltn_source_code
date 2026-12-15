import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { notificationCategory, preferenceCategories } from "./policy";
export const preferenceSchema = z.object({ category: z.enum(preferenceCategories), webPush: z.boolean().optional(), mobilePush: z.boolean().optional() }).strict().refine(input => input.webPush !== undefined || input.mobilePush !== undefined, "Chọn kênh cần cập nhật.");
export async function getNotificationPreferences(userId: string) {
  const rows = await prisma.notificationPreference.findMany({ where: { userId } });
  return preferenceCategories.map(category => {
    const row = rows.find(p => p.category === category);
    return { category, inApp: true as const, webPush: row?.webPush ?? true, mobilePush: row?.mobilePush ?? true, email: false as const };
  });
}
export async function updateNotificationPreferences(userId: string, raw: unknown) {
  const input = preferenceSchema.parse(raw);
  const data = { ...(input.webPush !== undefined ? { webPush: input.webPush } : {}), ...(input.mobilePush !== undefined ? { mobilePush: input.mobilePush } : {}) };
  await prisma.$transaction(async tx => {
    await tx.notificationPreference.upsert({ where: { userId_category: { userId, category: input.category } }, create: { userId, category: input.category, ...data }, update: data });
    await tx.auditLog.create({ data: { userId, action: "notifications.preferences.update", entityType: "User", entityId: userId, detail: JSON.stringify({ category: input.category, ...data }) } });
  });
  return getNotificationPreferences(userId);
}
export async function pushAllowed(userId: string, type: string, channel: "webPush" | "mobilePush", db: Prisma.TransactionClient = prisma) {
  const row = await db.notificationPreference.findUnique({ where: { userId_category: { userId, category: notificationCategory(type) } } });
  return row?.[channel] ?? true;
}
