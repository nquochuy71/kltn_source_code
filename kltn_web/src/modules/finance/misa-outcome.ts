import type { Prisma } from "@prisma/client";

// Only explicit, documented pre-issuance rejections may unlock that invoice for retry.
// Duplicate/number-allocation/system errors are deliberately NOT treated as safe failures.
const rejectedBeforeIssuance = new Set([
  "InvalidInvoiceData", "APINotSupportTypeInvoice", "TemplateNotExist",
  "InvoiceQuantityTooLarge", "LicenseInfo_NotBuy",
  "InvalidInvoiceDate",
]);

export function isDefinitiveMisaRejection(code: string | null | undefined) {
  return Boolean(code && rejectedBeforeIssuance.has(code));
}

export function misaFailureMessage(code: string | null | undefined) {
  if (code === "INVOICE_DATE_OVERDUE") return "Yêu cầu chưa gửi vì đã quá hạn ký/gửi. Cần kế toán xử lý trường hợp chậm; không tự đổi ngày hóa đơn.";
  if (code === "INVOICE_DATE_FUTURE") return "Ngày hóa đơn ở tương lai. Kiểm tra căn cứ nghiệp vụ trước khi phát hành.";
  if (code === "INVOICE_DATE_CALENDAR") return "Không xác định được hạn ký/gửi. Kiểm tra lịch làm việc và ngày lễ công ty.";
  if (code === "InvalidInvoiceDate") return "Ngày hóa đơn không hợp lệ hoặc sớm hơn ngày hóa đơn cuối cùng đã phát hành trên MISA. Kiểm tra ngày lập và ký hiệu hóa đơn trước khi thử lại.";
  return code ? `MISA từ chối phát hành (${code}). Kiểm tra dữ liệu và cấu hình trước khi thử lại.` : "MISA từ chối phát hành. Kiểm tra lại dữ liệu hóa đơn.";
}

export function isMisaPublicationLocked(issue: { status: string; attemptedAt?: unknown } | null | undefined) {
  if (!issue || issue.status === "FAILED") return false;
  return issue.status !== "PREVIEWED" || Boolean(issue.attemptedAt);
}

// Local worker lease, not a promise that MISA finished processing by this time.
// This exceeds the token (30s) + publishing (90s) HTTP timeouts.
export const MISA_DISPATCH_LEASE_MS = 150_000;

export function misaActiveDispatchWhere(now = new Date()): Prisma.MisaInvoiceIssueWhereInput {
  return { status: "PUBLISHING", attemptedAt: { gt: new Date(now.getTime() - MISA_DISPATCH_LEASE_MS) } };
}

export function misaReconcileDelay(attempt: number) {
  return Math.min(15 * 60_000, 30_000 * 2 ** Math.min(Math.max(attempt - 1, 0), 5));
}
