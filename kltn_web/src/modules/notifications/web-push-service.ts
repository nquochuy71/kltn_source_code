import webpush from "web-push";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { pushAllowed } from "./preferences";
import { chatMessageAlreadyRead } from "./read-state";
import { pushNotificationContent } from "./push-content";

export const subscriptionSchema = z.object({ endpoint: z.url().max(2048).refine(value => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && !url.port &&
    ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(url.hostname);
}), keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }) });

export function webPushConfig() {
  return { enabled: process.env.WEB_PUSH_ENABLED === "true" && Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT), publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "" };
}

export async function dispatchWebPushes() {
  if (!webPushConfig().enabled) return { processed: 0 };
  const now = new Date();
  const deadline = Date.now() + 30000;
  let processed = 0;
  const available = { status: "PENDING", nextAttemptAt: { lte: now }, OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] };
  const rows = await prisma.webPushDelivery.findMany({ where: available, take: 50, orderBy: { nextAttemptAt: "asc" } });
  for (const candidate of rows) {
    if (Date.now() >= deadline) break;
    const leaseUntil = new Date(Date.now() + 30000);
    const claim = await prisma.webPushDelivery.updateMany({ where: { ...available, id: candidate.id }, data: { leaseUntil, attempts: { increment: 1 } } });
    if (!claim.count) continue;
    processed++;
    const row = await prisma.webPushDelivery.findUnique({ where: { id: candidate.id }, include: { notification: true, subscription: { include: { user: { select: { active: true, deletedAt: true } } } } } });
    if (!row) continue;
    const finish = (status: string, retry = false, lastErrorCode: string | null = null) => prisma.webPushDelivery.updateMany({ where: { id: row.id, leaseUntil }, data: { status, lastErrorCode, leaseUntil: null, ...(retry ? { nextAttemptAt: new Date(Date.now() + 30000 * 2 ** row.attempts) } : {}) } });
    if (row.notification.read || row.subscription.revokedAt || !row.subscription.user.active || row.subscription.user.deletedAt || row.subscription.userId !== row.notification.userId || Date.now() - +row.notification.createdAt > 86400000 || (row.notification.type === "CHAT_MESSAGE" && row.notification.entityId && await chatMessageAlreadyRead(prisma, row.notification.userId, row.notification.entityId))) { await finish("CANCELLED", false, "INACTIVE_OR_READ"); continue; }
    if (!await pushAllowed(row.notification.userId, row.notification.type, "webPush")) { await finish("CANCELLED", false, "PREFERENCE_DISABLED"); continue; }
    try {
      await webpush.sendNotification({ endpoint: row.subscription.endpoint, keys: { p256dh: row.subscription.p256dh, auth: row.subscription.auth } }, JSON.stringify({ ...pushNotificationContent(row.notification), data: { id: row.notificationId, subscriptionId: row.subscriptionId } }), { timeout: 10000, TTL: 86400, vapidDetails: { subject: process.env.VAPID_SUBJECT!, publicKey: webPushConfig().publicKey, privateKey: process.env.VAPID_PRIVATE_KEY! } });
      await finish("SENT");
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await prisma.webPushSubscription.updateMany({ where: { id: row.subscriptionId, endpoint: row.subscription.endpoint }, data: { revokedAt: new Date() } });
      const retry = (!status || status === 429 || status >= 500) && row.attempts < 5;
      await finish(retry ? "PENDING" : "FAILED", retry, status ? `HTTP_${status}` : "SEND_UNAVAILABLE");
    }
  }
  return { processed };
}
