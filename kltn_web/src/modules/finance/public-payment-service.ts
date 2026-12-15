import "server-only";
import { prisma } from "@/lib/db";
import { buildSePayQrUrl, getSePayTestConfig } from "./bank-transfer-config";
import { verifyPublicPaymentToken } from "./public-payment-token";
import type { PublicInvoicePaymentData } from "./public-payment-types";

export class PublicPaymentUnavailable extends Error {
  constructor(public readonly status: 404 | 410 = 404) {
    super("Liên kết thanh toán không hợp lệ, đã hết hạn hoặc hóa đơn không còn khả dụng. Vui lòng liên hệ bên cung cấp dịch vụ để nhận liên kết mới.");
  }
}

/** Strictly read-only, including on mail scanners' GETs. Only the signed request's invoice is exposed. */
export async function readPublicInvoicePayment(token: string): Promise<PublicInvoicePaymentData> {
  const claims = verifyPublicPaymentToken(token);
  if (!claims) throw new PublicPaymentUnavailable();
  const request = await prisma.financePaymentRequest.findUnique({
    where: { id: claims.requestId },
    select: {
      status: true, code: true, customerId: true, invoiceAmount: true, invoiceSentAt: true, bankName: true, accountNumber: true,
      invoice: { select: {
        number: true, amount: true, paidAmount: true, dueDate: true, status: true, customerId: true,
        sentAt: true, deletedAt: true, isOpening: true, currency: true,
        customer: { select: { name: true, deletedAt: true } },
      } },
    },
  });
  const invoice = request?.invoice;
  if (!request || request.status !== "OPEN" || !invoice || invoice.deletedAt || invoice.customer.deletedAt
    || invoice.status === "DRAFT" || invoice.isOpening || (invoice.currency ?? "VND") !== "VND" || invoice.amount <= 0n
    || request.customerId !== invoice.customerId || request.invoiceAmount !== invoice.amount
    || (request.invoiceSentAt?.getTime() ?? null) !== (invoice.sentAt?.getTime() ?? null)) {
    throw new PublicPaymentUnavailable(410);
  }
  const remaining = invoice.amount > invoice.paidAmount ? invoice.amount - invoice.paidAmount : 0n;
  const data: PublicInvoicePaymentData = {
    state: remaining === 0n ? "PAID" : "READY", environment: "TEST", invoiceNumber: invoice.number || "Hóa đơn dịch vụ",
    customerName: invoice.customer.name, dueDate: invoice.dueDate?.toISOString() ?? null,
    amount: invoice.amount.toString(), paidAmount: invoice.paidAmount.toString(), remaining: remaining.toString(),
    checkedAt: new Date().toISOString(), qr: null, qrUnavailable: null,
  };
  // Settlement remains visible even when QR configuration is disabled or changed.
  if (remaining === 0n) return data;
  try {
    const config = getSePayTestConfig();
    if (request.accountNumber !== config.accountNumber || request.bankName !== config.bankName) {
      throw new Error("Tài khoản nhận đã thay đổi. Vui lòng liên hệ bên cung cấp dịch vụ để nhận liên kết mới.");
    }
    data.qr = {
      url: buildSePayQrUrl(config, { code: request.code, amount: remaining.toString() }),
      bankName: config.bankName, accountNumber: config.accountNumber, holderName: config.holderName, code: request.code,
    };
  } catch {
    data.qrUnavailable = "QR thử nghiệm hiện không khả dụng hoặc tài khoản nhận đã thay đổi. Vui lòng liên hệ bên cung cấp dịch vụ.";
  }
  return data;
}
