import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { runLeaveApprovalEscalations } from "@/modules/hr/leave-escalation";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) return NextResponse.json({ success: false }, { status: 401, headers });
  try {
    const data = await runLeaveApprovalEscalations();
    return NextResponse.json({ success: data.failed === 0, data }, { status: data.failed ? 503 : 200, headers });
  } catch {
    return NextResponse.json({ success: false, message: "Chưa thể kiểm tra đơn nghỉ phép chờ duyệt." }, { status: 503, headers });
  }
}
