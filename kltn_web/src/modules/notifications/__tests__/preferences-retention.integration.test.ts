import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { getNotificationPreferences, preferenceSchema, pushAllowed, updateNotificationPreferences } from "../preferences";
import { purgeOldNotificationsJob } from "../retention";
const id = randomUUID();
const other = randomUUID();
const now = new Date();
const old = (days: number) => new Date(+now - days * 86400000);
beforeAll(async () => { await prisma.user.createMany({ data: [id, other].map(userId => ({ id: userId, email: `${userId}@noti005.test`, name: "NOTI005 test", passwordHash: "test" })) }); });
afterAll(async () => { await prisma.auditLog.deleteMany({ where: { userId: { in: [id, other] } } }); await prisma.user.deleteMany({ where: { id: { in: [id, other] } } }); });
describe("notification preferences and retention", () => {
  it("enforces a 1000-row deletion batch and resumes safely", async () => {
    await prisma.notification.createMany({ data: Array.from({ length: 1005 }, () => ({ userId: id, title: "batch test", type: "TASK_ASSIGNED", read: true, readAt: old(70), createdAt: old(80) })) });
    expect(await purgeOldNotificationsJob(now, { userId: id, maxBatches: 1 })).toMatchObject({ deleted: 1000 });
    expect(await purgeOldNotificationsJob(now, { userId: id, maxBatches: 1 })).toMatchObject({ deleted: 5 });
  });
  it("cleans old terminal deliveries without removing pending deliveries", async () => {
    const notification = await prisma.notification.create({ data: { userId: id, title: "delivery cleanup", type: "TASK_ASSIGNED" } });
    const subscription = await prisma.webPushSubscription.create({ data: { userId: id, endpoint: `https://example.test/${randomUUID()}`, p256dh: "fixture", auth: "fixture" } });
    const sent = await prisma.webPushDelivery.create({ data: { notificationId: notification.id, subscriptionId: subscription.id, status: "SENT", updatedAt: old(15) } });
    const pendingNotification = await prisma.notification.create({ data: { userId: id, title: "pending", type: "TASK_ASSIGNED" } });
    const pending = await prisma.webPushDelivery.create({ data: { notificationId: pendingNotification.id, subscriptionId: subscription.id, status: "PENDING", updatedAt: old(15) } });
    expect(await purgeOldNotificationsJob(now, { userId: id, maxBatches: 3 })).toMatchObject({ deliveries: 1 });
    expect(await prisma.webPushDelivery.findUnique({ where: { id: sent.id } })).toBeNull();
    expect(await prisma.webPushDelivery.findUnique({ where: { id: pending.id } })).not.toBeNull();
  });
  it("keeps defaults and isolates preferences by user and channel", async () => {
    expect(await getNotificationPreferences(id)).toHaveLength(5);
    await updateNotificationPreferences(id, { category: "finance", webPush: false });
    expect(await pushAllowed(id, "PAYMENT_RECORDED", "webPush")).toBe(false);
    expect(await pushAllowed(id, "INVOICE_PUBLISHED", "mobilePush")).toBe(true);
    expect(await pushAllowed(other, "PAYMENT_RECORDED", "webPush")).toBe(true);
    expect(await pushAllowed(id, "LEAVE_REQUESTED", "webPush")).toBe(true);
    expect(preferenceSchema.safeParse({ category: "tasks", inApp: false, webPush: false }).success).toBe(false);
    expect(preferenceSchema.safeParse({ category: "tasks", userId: other, mobilePush: false }).success).toBe(false);
  });
  it("deletes in bounded batches, archives unread without forging read, and preserves critical/recent data", async () => {
    const base = { userId: id, title: "retention test", type: "TASK_ASSIGNED", pushPending: false };
    const removable = await prisma.notification.create({ data: { ...base, read: true, readAt: old(65), createdAt: old(70) } });
    const unread = await prisma.notification.create({ data: { ...base, read: false, createdAt: old(100) } });
    const critical = await prisma.notification.create({ data: { ...base, type: "TASK_SUBMITTED_FOR_REVIEW", priority: 1, read: true, readAt: old(80), createdAt: old(100) } });
    const legacyCritical = await prisma.notification.create({ data: { ...base, type: "LEAVE_REQUESTED", read: false, createdAt: old(200) } });
    const justRead = await prisma.notification.create({ data: { ...base, read: true, readAt: now, createdAt: old(100) } });
    const recent = await prisma.notification.create({ data: base });
    const criticalUnread = await prisma.notification.create({ data: { ...base, priority: 0, read: false, createdAt: old(200) } });
    const protectedOther = await prisma.notification.create({ data: { ...base, userId: other, read: true, readAt: old(100), createdAt: old(120) } });
    const result = await purgeOldNotificationsJob(now, { userId: id, maxBatches: 5 });
    expect(result).toMatchObject({ deleted: 1, archived: 1 });
    expect(await prisma.notification.findUnique({ where: { id: removable.id } })).toBeNull();
    const archive = await prisma.notificationArchive.findUniqueOrThrow({ where: { id: unread.id } });
    expect(archive.snapshot).toMatchObject({ read: false, readAt: null });
    expect(await prisma.notification.count({ where: { id: { in: [critical.id, legacyCritical.id, justRead.id, recent.id, criticalUnread.id, protectedOther.id] } } })).toBe(6);
    expect(await purgeOldNotificationsJob(now, { userId: id, maxBatches: 5 })).toMatchObject({ deleted: 0, archived: 0 });
  });
});
