import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { runMonthlyTasksCronJob } from "@/modules/cron/cron-service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const RequestBodySchema = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/, "Định dạng kỳ phải là YYYY-MM").optional(),
  dryRun: z.boolean().optional(),
  triggeredBy: z.string().optional(),
  schedulerName: z.string().optional(),
}).optional();

export async function POST(request: Request) {
  const cronSecret = request.headers.get("x-cron-secret");
  if (!verifyCronSecret(cronSecret)) {
    return NextResponse.json(
      { error: "Unauthorized: Invalid or missing x-cron-secret" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body = {};
  try {
    const json = await request.json().catch(() => ({}));
    const parsed = RequestBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Unprocessable Entity", details: parsed.error.format() },
        { status: 422, headers: { "Cache-Control": "no-store" } }
      );
    }
    body = parsed.data || {};
  } catch {
    // Body parsing error ignored for empty POST
  }

  const result = await runMonthlyTasksCronJob(body);
  const httpStatus = result.status === "SKIPPED" ? 409 : result.status === "FAILED" ? 500 : 200;

  return NextResponse.json(result, {
    status: httpStatus,
    headers: { "Cache-Control": "no-store" },
  });
}
