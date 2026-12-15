import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { runMisaQueueCronJob } from "@/modules/finance/misa-queue-cron";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const bodySchema = z.object({ schedulerName: z.string().trim().min(1).max(100).optional() }).strict();

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  const input = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!input.success) return NextResponse.json({ error: "Invalid request" }, { status: 422, headers });
  const result = await runMisaQueueCronJob(input.data.schedulerName);
  return NextResponse.json(result, { status: result.status === "FAILED" ? 500 : 200, headers });
}
