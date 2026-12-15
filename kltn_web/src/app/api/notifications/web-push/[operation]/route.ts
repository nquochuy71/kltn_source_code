import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { subscriptionSchema, webPushConfig } from "@/modules/notifications/web-push-service";
export async function GET() {
  if (!await getActor()) return NextResponse.json({}, { status: 401 });
  return NextResponse.json(webPushConfig(), { headers: { "Cache-Control": "no-store" } });
}
export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({}, { status: 401 });
  if (!await prisma.user.findFirst({ where: { id: actor.userId, active: true, deletedAt: null }, select: { id: true } })) return NextResponse.json({}, { status: 403 });
  // Behind a reverse proxy, Next.js can build request.url with the container's bind address.
  const configuredUrl = process.env.APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim();
  const appUrl = URL.parse(configuredUrl || request.url);
  if (!appUrl || !["http:", "https:"].includes(appUrl.protocol) || request.headers.get("origin") !== appUrl.origin) {
    return NextResponse.json({}, { status: 403 });
  }
  try {
    const { operation } = await context.params;
    const input = subscriptionSchema.parse(await request.json());
    if (operation === "status") return NextResponse.json({ subscribed: Boolean(await prisma.webPushSubscription.findFirst({ where: { endpoint: input.endpoint, userId: actor.userId, revokedAt: null }, select: { id: true } })) });
    if (operation === "unsubscribe") {
      await prisma.webPushSubscription.deleteMany({ where: { endpoint: input.endpoint, userId: actor.userId } });
    } else if (operation === "subscribe" && webPushConfig().enabled) {
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.endpoint})::bigint)`;
        const existing = await tx.webPushSubscription.findUnique({ where: { endpoint: input.endpoint } });
        if (existing && existing.userId !== actor.userId) await tx.webPushSubscription.delete({ where: { id: existing.id } });
        await tx.webPushSubscription.upsert({ where: { endpoint: input.endpoint }, create: { userId: actor.userId, endpoint: input.endpoint, ...input.keys }, update: { ...input.keys, revokedAt: null } });
      });
    } else return NextResponse.json({ error: "Web Push chưa được cấu hình." }, { status: 503 });
    return NextResponse.json({ success: true });
  } catch { return NextResponse.json({ error: "Không thể cập nhật đăng ký thông báo." }, { status: 400 }); }
}
