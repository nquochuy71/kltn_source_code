import { NextResponse } from "next/server";
import { finishMobileGoogleOAuth } from "@/modules/google/mobile-oauth";

export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const state = query.get("state");
    if (state && /^[a-zA-Z0-9_-]{43}$/.test(state)) {
      const target = await finishMobileGoogleOAuth({ state, code: query.get("code"), error: query.get("error") });
      if (target) {
        const response = NextResponse.redirect(target);
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("Referrer-Policy", "no-referrer");
        return response;
      }
    }
  } catch { /* Do not expose provider codes, token exchange errors or internal URLs. */ }
  return new Response("Phiên cấp quyền Google không hợp lệ hoặc đã hết hạn. Vui lòng quay lại ứng dụng và thử lại.", {
    status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
