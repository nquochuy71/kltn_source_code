import { NextResponse } from "next/server";
import { z } from "zod";
import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { getNotificationBadgeCount, getNotificationCounts } from "@/modules/notifications/badge";
import { NotificationService } from "@/modules/notifications/service";

const id = z.string().min(1).max(128);
const headers = { "Cache-Control": "private, no-store" };
const respond = (data: object, status = 200) => NextResponse.json(data, { status, headers });

async function hasBinding(userId: string, subscriptionId: string) {
  return !!await prisma.webPushSubscription.findFirst({
    where: { id: subscriptionId, userId, revokedAt: null, user: { active: true, deletedAt: null } },
    select: { id: true },
  });
}

export async function GET(request: Request) {
  const actor = await getActor();
  if (!actor) return respond({}, 401);
  const params = new URL(request.url).searchParams;
  const input = z.object({ account: id.optional(), subscriptionId: id.optional(), notificationId: id.optional() })
    .safeParse(Object.fromEntries(params));
  if (!input.success) return respond({}, 400);
  const { account, subscriptionId, notificationId } = input.data;
  if (subscriptionId && notificationId) {
    if (!await hasBinding(actor.userId, subscriptionId)) return respond({}, 404);
    const notification = await prisma.notification.findFirst({
      where: { id: notificationId, userId: actor.userId, read: false, seenAt: null }, select: { id: true },
    });
    return respond({ account: actor.userId, badgeCount: await getNotificationBadgeCount(actor.userId), deliver: !!notification });
  }
  if (account !== actor.userId || !await prisma.user.findFirst({ where: { id: actor.userId, active: true, deletedAt: null }, select: { id: true } })) return respond({}, 404);
  return respond({ badgeCount: await getNotificationBadgeCount(actor.userId) });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin !== new URL(request.url).origin &&
      (origin !== null || request.headers.get("sec-fetch-site") !== "same-origin")) return respond({}, 403);
  const actor = await getActor();
  if (!actor) return respond({}, 401);
  const input = z.object({ subscriptionId: id, notificationId: id }).safeParse(await request.json().catch(() => null));
  if (!input.success) return respond({}, 400);
  if (!await hasBinding(actor.userId, input.data.subscriptionId)) return respond({}, 404);
  const notification = await NotificationService.markNotificationAsRead(actor.userId, input.data.notificationId);
  if (!notification) return respond({}, 404);
  return respond({ account: actor.userId, ...await getNotificationCounts(actor.userId), link: notification.link });
}
