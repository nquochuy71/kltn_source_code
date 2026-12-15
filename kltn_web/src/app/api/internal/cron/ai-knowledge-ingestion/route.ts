import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { processKnowledgeIngestions } from "@/modules/ai/knowledge-ingestion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) return NextResponse.json({ success: false }, { status: 401, headers });
  try { return NextResponse.json({ success: true, data: await processKnowledgeIngestions() }, { headers }); }
  catch { return NextResponse.json({ success: false, message: "Chưa xử lý được hàng đợi tài liệu." }, { status: 503, headers }); }
}
