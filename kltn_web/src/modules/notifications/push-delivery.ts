import { z } from "zod";
import { prisma } from "@/lib/db";
import { pushConfiguration } from "./push-devices";
import { chatMessageAlreadyRead } from "./read-state";
import { pushAllowed } from "./preferences";
import { dispatchWebPushes, webPushConfig } from "./web-push-service";
import { pushNotificationContent } from "./push-content";

const ProviderResult = z.object({ status: z.enum(["ok", "error"]), id: z.string().optional(),
  details: z.object({ error: z.string().optional() }).optional() });
const providerCodes = new Set(["DeviceNotRegistered", "MessageTooBig", "MessageRateExceeded", "MismatchSenderId", "InvalidCredentials"]);
const providerCode = (result: z.infer<typeof ProviderResult>) => providerCodes.has(result.details?.error ?? "") ? result.details!.error! : "PROVIDER_ERROR";
const include = { notification: true, device: { include: { session: true, user: { select: { active: true, deletedAt: true } } } } } as const;
type Delivery = NonNullable<Awaited<ReturnType<typeof loadDelivery>>>;
function loadDelivery(id: string) { return prisma.mobilePushDelivery.findUnique({ where: { id }, include }); }
const oldestDeliveryDate = (now: Date) => new Date(now.getTime() - 86_400_000);

class ProviderError extends Error {
  constructor(readonly code: string, readonly retryable: boolean) { super(code); }
}

async function callExpo(path: "send" | "getReceipts", body: unknown): Promise<unknown> {
  const response = await fetch(`https://exp.host/--/api/v2/push/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json",
      ...(process.env.EXPO_PUSH_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_PUSH_ACCESS_TOKEN}` } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new ProviderError(`HTTP_${response.status}`, response.status === 429 || response.status >= 500);
  return response.json();
}

async function materializePendingPushes(now: Date) {
  const notifications = await prisma.notification.findMany({ where: { pushPending: true },
    select: { id: true }, orderBy: { createdAt: "asc" }, take: 50 });
  let failed = 0;
  for (const { id } of notifications) {
    try {
      await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM notifications WHERE id = ${id} FOR UPDATE`;
        const item = await tx.notification.findFirst({ where: { id, pushPending: true } });
        if (!item) return;
        if (item.type === "CHAT_MESSAGE" && item.entityId && await chatMessageAlreadyRead(tx, item.userId, item.entityId)) {
          await tx.notification.update({ where: { id }, data: { pushPending: false, read: true, readAt: now } });
          return;
        }
        if (!item.read && item.createdAt > oldestDeliveryDate(now)) {
          if (webPushConfig().enabled && await pushAllowed(item.userId, item.type, "webPush", tx)) {
            const subscriptions = await tx.webPushSubscription.findMany({ where: { userId: item.userId, revokedAt: null, user: { active: true, deletedAt: null } }, select: { id: true } });
            if (subscriptions.length) await tx.webPushDelivery.createMany({ data: subscriptions.map(s => ({ notificationId: id, subscriptionId: s.id })), skipDuplicates: true });
          }
          if (pushConfiguration().enabled && await pushAllowed(item.userId, item.type, "mobilePush", tx)) {
            const devices = await tx.mobilePushDevice.findMany({ where: { userId: item.userId, disabledAt: null,
              projectId: pushConfiguration().projectId!, session: { revokedAt: null, expiresAt: { gt: now } },
              user: { active: true, deletedAt: null } }, select: { id: true } });
            if (devices.length) await tx.mobilePushDelivery.createMany({
              data: devices.map(device => ({ notificationId: id, deviceId: device.id })), skipDuplicates: true,
            });
          }
        }
        await tx.notification.update({ where: { id }, data: { pushPending: false } });
      });
    } catch { failed++; } // Leave the outbox flag set for retry; an unavailable device cannot lose the in-app notification.
  }
  return failed;
}

function bindingActive(row: Delivery, now: Date) {
  return row.device.userId === row.notification.userId && row.device.session.userId === row.notification.userId &&
    row.device.projectId === pushConfiguration().projectId && !row.device.disabledAt && !row.device.session.revokedAt &&
    row.device.session.expiresAt > now && row.device.user.active && !row.device.user.deletedAt;
}

async function finish(row: Delivery, status: string, code: string | null = null, ticketId?: string) {
  return prisma.mobilePushDelivery.updateMany({ where: { id: row.id, leaseUntil: row.leaseUntil }, data: {
    status, lastErrorCode: code, leaseUntil: null, ...(ticketId ? { ticketId, nextAttemptAt: new Date(Date.now() + 15 * 60_000) } : {}),
  } });
}

async function fail(row: Delivery, code: string, retryable: boolean) {
  if (code === "DeviceNotRegistered") await prisma.mobilePushDevice.updateMany({
    where: { id: row.deviceId, token: row.device.token }, data: { disabledAt: new Date() },
  });
  const retry = retryable && row.attempts < 5;
  await prisma.mobilePushDelivery.updateMany({ where: { id: row.id, leaseUntil: row.leaseUntil }, data: {
    status: retry ? "PENDING" : "FAILED", lastErrorCode: code, leaseUntil: null,
    ...(retry ? { nextAttemptAt: new Date(Date.now() + Math.min(3600, 30 * 2 ** row.attempts) * 1000) } : {}),
  } });
}

async function sendBatch(claimed: Delivery[]) {
  const rows: Delivery[] = [];
  for (const row of claimed) {
    // A registration/account change may cascade-delete the job after it was claimed.
    const fresh = await loadDelivery(row.id);
    if (!fresh || fresh.status !== "PENDING" || !fresh.leaseUntil || +fresh.leaseUntil !== +(row.leaseUntil ?? 0)) continue;
    if (!bindingActive(fresh, new Date()) || fresh.notification.read) { await finish(fresh, "CANCELLED", "INACTIVE_OR_READ"); continue; }
    if (fresh.notification.type === "CHAT_MESSAGE" && fresh.notification.entityId && await chatMessageAlreadyRead(prisma, fresh.notification.userId, fresh.notification.entityId)) { await finish(fresh, "CANCELLED", "INACTIVE_OR_READ"); continue; }
    if (!await pushAllowed(fresh.notification.userId, fresh.notification.type, "mobilePush")) { await finish(fresh, "CANCELLED", "PREFERENCE_DISABLED"); continue; }
    rows.push(fresh);
  }
  if (!rows.length) return;
  try {
    const response = z.object({ data: z.array(ProviderResult) }).parse(await callExpo("send", rows.map(row => ({
      to: row.device.token, ...pushNotificationContent(row.notification),
      sound: "default", channelId: "default", priority: "high", ttl: 86_400,
      data: { notificationId: row.notificationId, recipientId: row.notification.userId },
    }))));
    if (response.data.length !== rows.length) throw new ProviderError("INVALID_RESPONSE", true);
    for (let index = 0; index < rows.length; index++) {
      const ticket = response.data[index];
      if (ticket.status === "ok" && ticket.id) await finish(rows[index], "RECEIPT", null, ticket.id);
      else if (ticket.status === "ok") await fail(rows[index], "INVALID_RESPONSE", true);
      else { const code = providerCode(ticket); await fail(rows[index], code, code === "MessageRateExceeded"); }
    }
  } catch (error) {
    for (const row of rows) await fail(row, error instanceof ProviderError ? error.code : "SEND_UNAVAILABLE",
      !(error instanceof ProviderError) || error.retryable);
  }
}

async function checkReceipts(rows: Delivery[]) {
  if (!rows.length) return;
  try {
    const response = z.object({ data: z.record(z.string(), ProviderResult) }).parse(await callExpo("getReceipts", { ids: rows.map(row => row.ticketId) }));
    for (const row of rows) {
      const receipt = response.data[row.ticketId!];
      if (!receipt) await postponeReceipt(row, "RECEIPT_PENDING");
      else if (receipt.status === "ok") await finish(row, "SENT");
      else { const code = providerCode(receipt); await fail(row, code, code === "MessageRateExceeded"); }
    }
  } catch {
    // A receipt outage does not mean the notification failed; never resend an accepted ticket for this reason.
    for (const row of rows) await postponeReceipt(row, "RECEIPT_UNAVAILABLE");
  }
}

async function postponeReceipt(row: Delivery, code: string) {
  await prisma.mobilePushDelivery.updateMany({ where: { id: row.id, leaseUntil: row.leaseUntil }, data: {
    leaseUntil: null, lastErrorCode: code, nextAttemptAt: new Date(Date.now() + 15 * 60_000),
  } });
}

export async function dispatchMobilePushes(materialize = true) {
  if (!pushConfiguration().enabled) return { enabled: false, processed: 0, enqueueFailures: 0 };
  const now = new Date();
  const enqueueFailures = materialize ? await materializePendingPushes(now) : 0;
  const available = { status: { in: ["PENDING", "RECEIPT"] }, nextAttemptAt: { lte: now },
    OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] };
  const candidates = await prisma.mobilePushDelivery.findMany({ where: available, orderBy: { nextAttemptAt: "asc" }, take: 50 });
  const sends: Delivery[] = [], receipts: Delivery[] = [];
  for (const candidate of candidates) {
    const claim = await prisma.mobilePushDelivery.updateMany({ where: { ...available, id: candidate.id }, data: {
      leaseUntil: new Date(now.getTime() + 90_000), ...(candidate.status === "PENDING" ? { attempts: { increment: 1 } } : {}),
    } });
    if (!claim.count) continue;
    const row = await loadDelivery(candidate.id);
    if (!row) continue;
    if (row.createdAt < oldestDeliveryDate(now)) { await finish(row, "FAILED", "EXPIRED"); continue; }
    if (row.status === "RECEIPT" && row.ticketId) { receipts.push(row); continue; }
    if (!bindingActive(row, now) || row.notification.read) { await finish(row, "CANCELLED", "INACTIVE_OR_READ"); continue; }
    sends.push(row);
  }
  await sendBatch(sends);
  await checkReceipts(receipts);
  return { enabled: true, processed: sends.length + receipts.length, enqueueFailures };
}

export async function dispatchPushes() {
  const { flushNotificationAggregates } = await import("./aggregation-service");
  await flushNotificationAggregates();
  const enqueueFailures = await materializePendingPushes(new Date());
  const results = await Promise.allSettled([dispatchMobilePushes(false), dispatchWebPushes()]);
  return { enqueueFailures, failedChannels: results.filter(r => r.status === "rejected").length,
    processed: results.reduce((sum, result) => sum + (result.status === "fulfilled" ? result.value.processed : 0), 0) };
}
