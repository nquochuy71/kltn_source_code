import { prisma } from "@/lib/db";
import type { PolicySubject } from "@/lib/access-policy";
import { getInvoiceScopeWhere } from "@/lib/access-scope";
import type { Prisma } from "@prisma/client";
import { invoiceDayStart, type InvoicePaymentStatus } from "./invoice-status";

export type InvoiceStateFilters = {
  status?: "DRAFT" | "POSTED";
  paymentStatus?: InvoicePaymentStatus;
  overdue?: boolean;
};

/** Apply financial predicates in SQL, before counting or paginating. */
export function invoiceStateWhere(filters: InvoiceStateFilters, now = new Date()): Prisma.InvoiceWhereInput {
  const conditions: Prisma.InvoiceWhereInput[] = [];
  const amount = prisma.invoice.fields.amount;
  if (filters.status) conditions.push({ status: filters.status });
  if (filters.paymentStatus) {
    conditions.push({ status: "POSTED" });
    if (filters.paymentStatus === "PAID") conditions.push({ paidAmount: { gte: amount } });
    else if (filters.paymentStatus === "PARTIAL") conditions.push({ paidAmount: { gt: 0n, lt: amount } });
    else conditions.push({ paidAmount: 0n, amount: { gt: 0n } });
  }
  if (filters.overdue !== undefined) {
    const overdue: Prisma.InvoiceWhereInput = {
      status: "POSTED", paidAmount: { lt: amount }, dueDate: { lt: invoiceDayStart(now) },
    };
    conditions.push(filters.overdue ? overdue : { OR: [
      { status: "DRAFT" }, { paidAmount: { gte: amount } },
      { dueDate: null }, { dueDate: { gte: invoiceDayStart(now) } },
    ] });
  }
  return conditions.length ? { AND: conditions } : {};
}

export async function overdueInvoiceDigestWhere(subject: PolicySubject, now: Date): Promise<Prisma.InvoiceWhereInput> {
  const scope = await getInvoiceScopeWhere(subject);
  return { AND: [scope, invoiceStateWhere({ overdue: true }, now), { customer: { deletedAt: null } }] };
}

export function outstandingInvoiceWhere(): Prisma.InvoiceWhereInput {
  return { status: "POSTED", paidAmount: { lt: prisma.invoice.fields.amount } };
}
