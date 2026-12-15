"use server";
import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { getNotificationPreferences, updateNotificationPreferences } from "./preferences";
async function requirePreferenceUser() {
  const actor = await getActor();
  if (!actor || !await prisma.user.findFirst({ where: { id: actor.userId, active: true, deletedAt: null }, select: { id: true } })) throw new Error("Vui lòng đăng nhập lại.");
  return actor.userId;
}
export async function getNotificationPreferencesAction() { return getNotificationPreferences(await requirePreferenceUser()); }
export async function updateNotificationPreferencesAction(raw: unknown) { return updateNotificationPreferences(await requirePreferenceUser(), raw); }
