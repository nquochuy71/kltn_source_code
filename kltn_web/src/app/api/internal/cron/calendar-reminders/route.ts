import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { runCalendarRemindersCronJob } from "@/modules/cron/cron-service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const RequestBodySchema = z.object({
  dryRun: z.boolean().optional(),
  triggeredBy: z.string().trim().max(100).optional(),
  schedulerName: z.string().trim().max(100).optional(),
}).optional();

export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) {
    return NextResponse.json({ error: "Unauthorized: Invalid or missing x-cron-secret" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const parsed = RequestBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Unprocessable Entity", details: parsed.error.format() }, { status: 422, headers: { "Cache-Control": "no-store" } });
  }
  const result = await runCalendarRemindersCronJob(parsed.data ?? {});
  const status = result.status === "SUCCESS" ? 200 : result.status === "SKIPPED" ? 409 : 500;
  return NextResponse.json({ success: result.status === "SUCCESS", data: result }, { status, headers: { "Cache-Control": "no-store" } });
}
