import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { runMonthlyInvoicesCronJob } from "@/modules/cron/cron-service";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const PeriodSchema = z.string()
  .regex(/^\d{4}-\d{2}$/, "Định dạng kỳ phải là YYYY-MM")
  .refine((value) => {
    const month = Number(value.slice(5, 7));
    return month >= 1 && month <= 12;
  }, "Tháng phải nằm trong khoảng từ 01 đến 12");

const RequestBodySchema = z.object({
  period: PeriodSchema.optional(),
  dryRun: z.boolean().optional(),
  triggeredBy: z.string().trim().max(100).optional(),
  schedulerName: z.string().trim().max(100).optional(),
}).optional();

export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) {
    return NextResponse.json(
      { error: "Unauthorized: Invalid or missing x-cron-secret" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const json = await request.json().catch(() => ({}));
  const parsed = RequestBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Unprocessable Entity", details: parsed.error.format() },
      { status: 422, headers: { "Cache-Control": "no-store" } },
    );
  }

  const result = await runMonthlyInvoicesCronJob(parsed.data || {});
  const httpStatus = result.status === "SKIPPED" ? 409 : result.status === "FAILED" ? 500 : 200;

  return NextResponse.json(result, {
    status: httpStatus,
    headers: { "Cache-Control": "no-store" },
  });
}
