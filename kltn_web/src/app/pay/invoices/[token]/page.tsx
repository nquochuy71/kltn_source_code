import type { Metadata } from "next";
import { PublicInvoicePayment } from "@/modules/finance/components/PublicInvoicePayment";
import { PublicPaymentUnavailable, readPublicInvoicePayment } from "@/modules/finance/public-payment-service";
import type { PublicInvoicePaymentData } from "@/modules/finance/public-payment-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Công nợ và thanh toán", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PublicInvoicePaymentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let data: PublicInvoicePaymentData | null = null;
  let message = "Trang thanh toán tạm thời chưa khả dụng. Vui lòng liên hệ bên cung cấp dịch vụ hoặc thử lại sau.";
  try {
    data = await readPublicInvoicePayment(token);
  } catch (error) {
    if (error instanceof PublicPaymentUnavailable) message = error.message;
  }
  if (!data) return <main className="mx-auto w-full max-w-xl space-y-3 px-4 py-12"><h1 className="text-xl font-semibold">Không thể mở thông tin thanh toán</h1><p role="alert" className="text-sm text-zinc-600 dark:text-zinc-400">{message}</p></main>;
  return <PublicInvoicePayment token={token} initialData={data} />;
}
