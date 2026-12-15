"use server";

import { getActor } from "@/lib/actor";
import { captureNotificationSnapshot, getNotificationBadgeCount, getNotificationCounts, markNotificationSnapshotSeen } from "./badge";
import { NotificationService } from "./service";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { z } from "zod";

export async function fetchNotificationPageAction(query: unknown, captureSeen = false) {
  const actor = await getActor();
  if (!actor) throw new Error("Vui lòng đăng nhập lại.");
  if (captureSeen) return prisma.$transaction(async (db) => ({
    ...await NotificationService.getUserNotificationPage(actor.userId, query, db),
    ...await captureNotificationSnapshot(actor.userId, db), account: actor.userId,
  }), { isolationLevel: "RepeatableRead" });
  return { ...await NotificationService.getUserNotificationPage(actor.userId, query), badgeCount: await getNotificationBadgeCount(actor.userId), seenTokens: [] as string[], account: actor.userId };
}

export async function clearReadNotificationsAction(account?: string) {
  const actor = await getActor();
  if (!actor || (account !== undefined && account !== actor.userId)) throw new Error("Vui lòng đăng nhập lại.");
  return prisma.notification.deleteMany({ where: { userId: actor.userId, read: true } });
}

export async function deleteNotificationAction(rawId: string, account?: string) {
  const actor = await getActor();
  if (!actor || (account !== undefined && account !== actor.userId)) throw new Error("Vui lòng đăng nhập lại.");
  const id = z.string().trim().min(1).max(128).parse(rawId);
  return prisma.notification.deleteMany({ where: { id, userId: actor.userId } });
}

/**
 * Lấy danh sách thông báo, số lượng chưa đọc và các cảnh báo động của user hiện tại
 */
export async function fetchUserNotificationsAction(limit = 20, captureSeen = false) {
  const actor = await getActor();
  if (!actor) {
    return { notifications: [], unreadCount: 0, badgeCount: 0, seenTokens: [] as string[], account: null, alerts: [] };
  }

  limit = z.number().int().min(1).max(100).parse(limit);
  const [list, alerts] = await Promise.all([
    captureSeen ? prisma.$transaction(async (db) => ({
      ...await NotificationService.getUserNotifications(actor.userId, limit, db),
      ...await captureNotificationSnapshot(actor.userId, db),
    }), { isolationLevel: "RepeatableRead" }) : Promise.all([
      NotificationService.getUserNotifications(actor.userId, limit), getNotificationBadgeCount(actor.userId),
    ]).then(([data, badgeCount]) => ({ ...data, badgeCount, seenTokens: [] as string[] })),
    NotificationService.getUserAlerts(actor.userId, actor.role, actor.roles),
  ]);

  return {
    notifications: list.notifications.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      link: n.link,
      type: n.type,
      read: n.read,
      createdAt: n.createdAt,
    })),
    unreadCount: list.unreadCount, badgeCount: list.badgeCount, seenTokens: list.seenTokens, account: actor.userId,
    alerts,
  };
}

/**
 * Đánh dấu 1 thông báo là đã đọc
 */
export async function markNotificationReadAction(notificationId: string, account?: string) {
  const actor = await getActor();
  if (!actor || (account !== undefined && account !== actor.userId)) throw new Error("Vui lòng đăng nhập lại.");
  notificationId = z.string().trim().min(1).max(128).parse(notificationId);

  await NotificationService.markNotificationAsRead(actor.userId, notificationId);
  return getNotificationCounts(actor.userId);
}

/**
 * Đánh dấu tất cả thông báo chưa đọc của user là đã đọc
 */
export async function markAllNotificationsReadAction(account?: string) {
  const actor = await getActor();
  if (!actor || (account !== undefined && account !== actor.userId)) throw new Error("Vui lòng đăng nhập lại.");

  await NotificationService.markAllNotificationsAsRead(actor.userId);
  revalidatePath("/", "layout");
  return getNotificationCounts(actor.userId);
}

export async function markNotificationsSeenAction(token: unknown) {
  const actor = await getActor();
  if (!actor) throw new Error("Vui lòng đăng nhập lại.");
  await markNotificationSnapshotSeen(actor.userId, token);
  return getNotificationCounts(actor.userId);
}
