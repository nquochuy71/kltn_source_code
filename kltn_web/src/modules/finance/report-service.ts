import { prisma } from "@/lib/db";
import { financeMonthRange, groupFinanceAmounts, prepaidBalanceAtCutoff } from "./report-period";
import { isInvoiceOverdue } from "./invoice-status";

export async function getFinanceMonthSummary(period: string, now = new Date()) {
  const range = financeMonthRange(period);
  return prisma.$transaction(async (tx) => {
    const [invoices, receipts, customers, laterPayments] = await Promise.all([
      tx.invoice.findMany({
        where: { deletedAt: null, period, status: "POSTED" },
        select: { amount: true, paidAmount: true, dueDate: true, customerType: true },
      }),
      tx.paymentLedger.findMany({ where: { deletedAt: null, paidDate: range }, select: { amount: true, customerType: true } }),
      tx.customer.findMany({ where: { deletedAt: null }, select: { id: true, prepaidBalance: true, customerType: true } }),
      tx.paymentLedger.findMany({
        where: { paidDate: { gte: range.lt }, customer: { deletedAt: null } },
        select: { customerId: true, invoiceId: true, amount: true, prepaidDelta: true },
      }),
    ]);
    const laterByCustomer = new Map<string, typeof laterPayments>();
    for (const payment of laterPayments) {
      const rows = laterByCustomer.get(payment.customerId) ?? [];
      rows.push(payment);
      laterByCustomer.set(payment.customerId, rows);
    }
    const balances = customers.map((customer) => ({
      customerType: customer.customerType,
      balance: prepaidBalanceAtCutoff(customer.prepaidBalance, laterByCustomer.get(customer.id) ?? []),
    }));
    const knownPrepaid = groupFinanceAmounts(balances.filter((row) => row.balance !== null).map((row) => ({ customerType: row.customerType, amount: row.balance! })));
    const unknown = balances.filter((row) => row.balance === null);
    const prepaid = {
      total: unknown.length ? null : knownPrepaid.total,
      enterprise: unknown.some((row) => row.customerType === "DOANH_NGHIEP") ? null : knownPrepaid.enterprise,
      household: unknown.some((row) => row.customerType === "HO_KINH_DOANH") ? null : knownPrepaid.household,
      review: unknown.some((row) => !row.customerType) ? null : knownPrepaid.review,
    };
    const remaining = invoices.map((invoice) => ({ ...invoice, amount: invoice.amount > invoice.paidAmount ? invoice.amount - invoice.paidAmount : 0n }));
    return {
      receivables: groupFinanceAmounts(remaining),
      overdue: groupFinanceAmounts(invoices.filter((invoice) => isInvoiceOverdue({ ...invoice, status: "POSTED" }, now))
        .map((invoice) => ({ ...invoice, amount: invoice.amount - invoice.paidAmount }))),
      income: groupFinanceAmounts(receipts),
      prepaid,
    };
  }, { isolationLevel: "RepeatableRead" });
}
