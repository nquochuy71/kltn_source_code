import { NextResponse } from "next/server";
import { PublicPaymentUnavailable, readPublicInvoicePayment } from "@/modules/finance/public-payment-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const data = await readPublicInvoicePayment(token);
    return NextResponse.json({ success: true, data }, { headers });
  } catch (error) {
    const known = error instanceof PublicPaymentUnavailable;
    return NextResponse.json({ success: false, message: known ? error.message : "Trang thanh toán tạm thời chưa khả dụng. Vui lòng thử lại sau." }, { status: known ? error.status : 503, headers });
  }
}
