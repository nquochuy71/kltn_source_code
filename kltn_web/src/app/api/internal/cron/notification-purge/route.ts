import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { purgeOldNotificationsJob } from "@/modules/notifications/retention";
export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) return NextResponse.json({}, { status: 401 });
  try { return NextResponse.json(await purgeOldNotificationsJob(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return NextResponse.json({ error: "Notification retention unavailable" }, { status: 503 }); }
}
