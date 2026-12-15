import { createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";

const chunkSize = 400;
const tokenSchema = z.object({
  userId: z.string(),
  expiresAt: z.number(),
  ids: z.array(z.string().min(1).max(128)).min(1).max(chunkSize),
});

function sign(body: string) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Thiếu cấu hình xác thực thông báo.");
  return createHmac("sha256", secret).update("notification-seen:v1:").update(body).digest();
}

export async function getNotificationBadgeCount(userId: string, db: Prisma.TransactionClient = prisma) {
  return db.notification.count({ where: { userId, read: false, seenAt: null } });
}

export async function captureNotificationSnapshot(userId: string, db: Prisma.TransactionClient) {
  const rows = await db.notification.findMany({
    where: { userId, read: false, seenAt: null },
    select: { id: true },
  });
  const expiresAt = Date.now() + 10 * 60_000;
  const tokens: string[] = [];
  // Exact IDs preserve visibility when transactions commit out of timestamp order.
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const ids = rows.slice(offset, offset + chunkSize).map((row) => row.id);
    const body = Buffer.from(JSON.stringify({ userId, expiresAt, ids })).toString("base64url");
    tokens.push(body + "." + sign(body).toString("base64url"));
  }
  return { badgeCount: rows.length, seenTokens: tokens };
}

export async function markNotificationSnapshotSeen(userId: string, token: unknown) {
  const value = z.string().min(1).max(80_000).regex(/^[\w-]+\.[\w-]+$/).parse(token);
  const [body, mac] = value.split(".");
  const received = Buffer.from(mac, "base64url");
  const expected = sign(body);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new Error("Mốc thông báo không hợp lệ.");
  const snapshot = tokenSchema.parse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
  if (snapshot.userId !== userId || snapshot.expiresAt <= Date.now()) throw new Error("Mốc thông báo đã hết hiệu lực.");
  await prisma.notification.updateMany({
    where: { userId, id: { in: snapshot.ids }, read: false, seenAt: null },
    data: { seenAt: new Date() },
  });
}

export async function getNotificationCounts(userId: string) {
  const [unreadCount, badgeCount] = await Promise.all([
    prisma.notification.count({ where: { userId, read: false } }),
    getNotificationBadgeCount(userId),
  ]);
  return { unreadCount, badgeCount };
}
