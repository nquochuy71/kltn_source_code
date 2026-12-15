export type InvoicePaymentStatus = "UNPAID" | "PARTIAL" | "PAID";

type InvoiceAmounts = { amount: bigint | number | string; paidAmount: bigint | number | string };
type InvoiceState = InvoiceAmounts & { status: string; dueDate?: Date | string | null };
const DAY_MS = 86_400_000;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

function businessDay(date: Date | string) {
  return Math.floor((new Date(date).getTime() + VIETNAM_OFFSET_MS) / DAY_MS);
}

/** A due date remains payable throughout that calendar day in Vietnam. */
export function invoiceDayStart(now = new Date()) {
  return new Date(businessDay(now) * DAY_MS - VIETNAM_OFFSET_MS);
}

export function invoiceRemainingAmount(invoice: InvoiceAmounts): bigint {
  const remaining = BigInt(invoice.amount) - BigInt(invoice.paidAmount);
  return remaining > 0n ? remaining : 0n;
}

export function invoicePaymentStatus(invoice: InvoiceAmounts & { status: string }): InvoicePaymentStatus | null {
  if (invoice.status === "DRAFT") return null;
  if (invoiceRemainingAmount(invoice) === 0n) return "PAID";
  return BigInt(invoice.paidAmount) > 0n ? "PARTIAL" : "UNPAID";
}

export function invoiceOverdueDays(invoice: InvoiceState, now = new Date()): number {
  if (invoice.status === "DRAFT" || !invoice.dueDate || invoiceRemainingAmount(invoice) === 0n) return 0;
  const days = businessDay(now) - businessDay(invoice.dueDate);
  return Number.isFinite(days) ? Math.max(0, days) : 0;
}

export function isInvoiceOverdue(invoice: InvoiceState, now = new Date()): boolean {
  return invoiceOverdueDays(invoice, now) > 0;
}
