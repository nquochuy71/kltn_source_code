import { type NextRequest, NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { runStuckEscalationCronJob } from "@/modules/cron/cron-service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * POST /api/internal/escalation-job
 * @deprecated Endpoint legacy để leo thang vướng mắc. Hãy chuyển sang /api/internal/cron/stuck-escalation
 */
export async function POST(req: NextRequest) {
  const cronSecret = req.headers.get("x-cron-secret");
  const token = req.headers.get("x-internal-token");
  const expectedToken = process.env.INTERNAL_API_TOKEN;

  const isCronSecretValid = verifyCronSecret(cronSecret);
  const isLegacyTokenValid = Boolean(expectedToken && token === expectedToken);

  if (!isCronSecretValid && !isLegacyTokenValid) {
    return NextResponse.json(
      { error: "Unauthorized: Invalid token or secret" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await runStuckEscalationCronJob({ triggeredBy: "LEGACY_ENDPOINT" });
  const httpStatus = result.status === "SKIPPED" ? 409 : result.status === "FAILED" ? 500 : 200;

  return NextResponse.json(
    { success: result.status === "SUCCESS", ...result },
    {
      status: httpStatus,
      headers: {
        "Cache-Control": "no-store",
        Warning: '299 - "Deprecated API: Use /api/internal/cron/stuck-escalation instead"',
      },
    }
  );
}
