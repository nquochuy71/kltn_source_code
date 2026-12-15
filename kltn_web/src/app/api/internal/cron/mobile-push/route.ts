import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { dispatchPushes } from "@/modules/notifications/push-delivery";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await dispatchPushes();
    return NextResponse.json(result, { status: result.enqueueFailures || result.failedChannels ? 503 : 200, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Push dispatch unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
