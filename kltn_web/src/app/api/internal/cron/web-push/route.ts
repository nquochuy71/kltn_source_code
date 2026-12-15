import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { dispatchPushes } from "@/modules/notifications/push-delivery";
export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) return NextResponse.json({}, { status: 401 });
  try { const result = await dispatchPushes(); return NextResponse.json(result, { status: result.enqueueFailures || result.failedChannels ? 503 : 200 }); }
  catch { return NextResponse.json({ error: "Dispatch unavailable" }, { status: 503 }); }
}
