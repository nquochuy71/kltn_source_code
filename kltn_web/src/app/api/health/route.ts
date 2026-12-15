import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Readiness only: no credentials, database contents or environment details. */
export function GET() {
  return NextResponse.json({ status: "ok", service: "kltn-web" }, { headers: { "Cache-Control": "no-store" } });
}
