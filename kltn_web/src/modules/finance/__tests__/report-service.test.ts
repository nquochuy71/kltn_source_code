import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ invoice: vi.fn(), ledger: vi.fn(), customer: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $transaction: async (run: (tx: unknown) => unknown) => run({
  invoice: { findMany: mocks.invoice }, paymentLedger: { findMany: mocks.ledger }, customer: { findMany: mocks.customer },
}) } }));
import { getFinanceMonthSummary } from "../report-service";
import { invoiceOverdueDays, invoicePaymentStatus, isInvoiceOverdue } from "../invoice-status";

describe("finance month summary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.invoice.mockResolvedValue([
      { amount: 5_000_000n, paidAmount: 1_000_000n, dueDate: new Date("2026-09-15"), customerType: "DOANH_NGHIEP" },
      { amount: 1_000_000n, paidAmount: 0n, dueDate: new Date("2026-11-01"), customerType: "HO_KINH_DOANH" },
    ]);
    mocks.ledger.mockResolvedValueOnce([{ amount: 2_000_000n, customerType: "DOANH_NGHIEP" }, { amount: -500_000n, customerType: "DOANH_NGHIEP" }])
      .mockResolvedValueOnce([{ customerId: "a", invoiceId: null, amount: 1_000_000n, prepaidDelta: 1_000_000n }]);
    mocks.customer.mockResolvedValue([{ id: "a", prepaidBalance: 3_500_000n, customerType: "DOANH_NGHIEP" }]);
  });
  it("applies the same period to invoice debt, paid-date receipts, and prepaid cutoff", async () => {
    const summary = await getFinanceMonthSummary("2026-09", new Date("2026-10-08"));
    expect(mocks.invoice.mock.calls[0][0].where).toMatchObject({ period: "2026-09", deletedAt: null, status: "POSTED" });
    expect(mocks.ledger.mock.calls[0][0].where).toMatchObject({ paidDate: { gte: new Date("2026-09-01T00:00:00+07:00"), lt: new Date("2026-10-01T00:00:00+07:00") } });
    expect(mocks.ledger.mock.calls[1][0].where.paidDate.gte).toEqual(new Date("2026-10-01T00:00:00+07:00"));
    expect(summary.receivables.total).toBe(5_000_000n);
    expect(summary.overdue.total).toBe(4_000_000n);
    expect(summary.income.total).toBe(1_500_000n);
    expect(summary.prepaid.total).toBe(2_500_000n);
  });
  it("marks uncertain prepaid totals, not a misleading zero", async () => {
    mocks.ledger.mockReset().mockResolvedValueOnce([]).mockResolvedValueOnce([{ customerId: "a", invoiceId: "old-invoice", amount: 500_000n, prepaidDelta: null }]);
    const summary = await getFinanceMonthSummary("2026-09");
    expect(summary.prepaid).toEqual({ total: null, enterprise: null, household: 0n, review: 0n });
  });
  it("does not count a payment due today as overdue", async () => {
    mocks.invoice.mockResolvedValue([{ amount: 100n, paidAmount: 20n, dueDate: new Date("2026-11-05T00:00:00Z"), customerType: "DOANH_NGHIEP" }]);
    const summary = await getFinanceMonthSummary("2026-11", new Date("2026-11-05T16:59:59Z"));
    expect(summary.receivables.total).toBe(80n);
    expect(summary.overdue.total).toBe(0n);
  });
});

describe("payment and lateness are independent of document state", () => {
  const row = { status: "POSTED", amount: 100n, paidAmount: 0n, dueDate: new Date("2026-11-05T00:00:00Z") };
  it.each([
    [0n, "UNPAID", true], [25n, "PARTIAL", true], [100n, "PAID", false], [110n, "PAID", false],
  ])("derives payment and debt for amount paid %s", (paidAmount, payment, overdue) => {
    const invoice = { ...row, paidAmount };
    expect(invoicePaymentStatus(invoice)).toBe(payment);
    expect(isInvoiceOverdue(invoice, new Date("2026-11-06T00:00:00+07:00"))).toBe(overdue);
  });
  it("switches at Vietnam midnight and counts calendar days", () => {
    expect(isInvoiceOverdue(row, new Date("2026-11-05T16:59:59Z"))).toBe(false);
    expect(invoiceOverdueDays(row, new Date("2026-11-05T17:00:00Z"))).toBe(1);
  });
  it("does not age a draft or an invoice without a due date", () => {
    const now = new Date("2026-12-01");
    expect(invoicePaymentStatus({ ...row, status: "DRAFT" })).toBeNull();
    expect(isInvoiceOverdue({ ...row, status: "DRAFT" }, now)).toBe(false);
    expect(isInvoiceOverdue({ ...row, dueDate: null }, now)).toBe(false);
  });
  it("recomputes arrears immediately after a reversal, keeping the document posted", () => {
    const now = new Date("2026-11-06");
    expect(isInvoiceOverdue({ ...row, paidAmount: 100n }, now)).toBe(false);
    expect(isInvoiceOverdue({ ...row, paidAmount: 50n }, now)).toBe(true);
    expect(row.status).toBe("POSTED");
  });
});
