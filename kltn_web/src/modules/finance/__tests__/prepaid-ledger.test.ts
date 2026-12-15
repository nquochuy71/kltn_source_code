import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ customerFind: vi.fn(), customerUpdate: vi.fn(), invoiceFind: vi.fn(), invoiceUpdate: vi.fn(), ledgerFind: vi.fn(), ledgerCreate: vi.fn(), ledgerUpdate: vi.fn(), auditCreate: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $transaction: async (run: (tx: unknown) => unknown) => run({
  $queryRaw: vi.fn().mockResolvedValue([]),
  customer: { findUnique: mocks.customerFind, update: mocks.customerUpdate },
  invoice: { findUnique: mocks.invoiceFind, update: mocks.invoiceUpdate },
  paymentLedger: { findUnique: mocks.ledgerFind, create: mocks.ledgerCreate, update: mocks.ledgerUpdate },
  auditLog: { create: mocks.auditCreate },
}) } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/push", () => ({ notify: vi.fn() }));
import { recordPayment, reversePayment } from "../service";

describe("precise prepaid movement recording", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.customerFind.mockResolvedValue({ id: "c", customerType: "DOANH_NGHIEP" });
    mocks.invoiceFind.mockResolvedValue({ id: "i", customerId: "c", deletedAt: null, status: "POSTED", amount: 5_000_000n, paidAmount: 0n, paidDate: null });
    mocks.ledgerCreate.mockImplementation(async ({ data }) => ({ id: "ledger", ...data }));
  });
  it("stores the entire unallocated receipt as prepaid regardless of the UI kind", async () => {
    const result = await recordPayment({ customerId: "c", amount: 1_000_000, paidDate: new Date("2026-09-15"), period: "2026-09", kind: "PAYMENT" });
    expect(result.prepaidDelta).toBe(1_000_000);
    expect(mocks.customerUpdate.mock.calls[0][0].data.prepaidBalance.increment).toBe(1_000_000n);
    expect(mocks.auditCreate).toHaveBeenCalledOnce();
  });
  it("separates invoice settlement from excess without treating the whole payment as prepaid", async () => {
    const result = await recordPayment({ customerId: "c", invoiceId: "i", amount: 5_500_000, paidDate: new Date("2026-09-15"), period: "2026-09", kind: "PAYMENT" });
    expect(result.prepaidDelta).toBe(500_000);
    expect(mocks.invoiceUpdate.mock.calls[0][0].data.paidAmount).toBe(5_000_000n);
    expect(mocks.customerUpdate.mock.calls[0][0].data.prepaidBalance.increment).toBe(500_000n);
  });
  it("records zero prepaid movement for an ordinary invoice payment", async () => {
    const result = await recordPayment({ customerId: "c", invoiceId: "i", amount: 1_000_000, paidDate: new Date("2026-09-15"), period: "2026-09", kind: "PAYMENT" });
    expect(result.prepaidDelta).toBe(0);
    expect(mocks.customerUpdate).not.toHaveBeenCalled();
  });
  it.each(["CASH", "BANK_TRANSFER"] as const)("stores actual channel %s independently of allocation", async (paymentChannel) => {
    await recordPayment({ customerId: "c", invoiceId: "i", amount: 1_000_000, paidDate: new Date("2026-10-15"), period: "2026-10", kind: "PAYMENT", paymentChannel });
    expect(mocks.ledgerCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ paymentChannel, amount: 1_000_000n, prepaidDelta: 0n }) });
  });
  it("rejects payments against another customer's invoice", async () => {
    mocks.invoiceFind.mockResolvedValue({ customerId: "other" });
    await expect(recordPayment({ customerId: "c", invoiceId: "i", amount: 1_000_000, paidDate: new Date(), period: "2026-09", kind: "PAYMENT" })).rejects.toThrow("khách hàng đã chọn");
    expect(mocks.invoiceUpdate).not.toHaveBeenCalled();
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });
  it("rejects payments against draft or deleted invoices", async () => {
    mocks.invoiceFind.mockResolvedValue({ customerId: "c", status: "DRAFT" });
    await expect(recordPayment({ customerId: "c", invoiceId: "i", amount: 1_000_000, paidDate: new Date(), period: "2026-09", kind: "PAYMENT" })).rejects.toThrow("chưa được xác nhận");
    mocks.invoiceFind.mockResolvedValue({ customerId: "c", deletedAt: new Date() });
    await expect(recordPayment({ customerId: "c", invoiceId: "i", amount: 1_000_000, paidDate: new Date(), period: "2026-09", kind: "PAYMENT" })).rejects.toThrow("đã bị xóa");
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });
  it("reverses only the allocated invoice amount and removes the recorded excess", async () => {
    mocks.ledgerFind.mockResolvedValue({ id: "original", customerId: "c", invoiceId: "i", amount: 5_500_000n, prepaidDelta: 500_000n, reversedById: null, commissionAmount: 0n, customerType: "DOANH_NGHIEP", period: "2026-09", paymentChannel: "BANK_TRANSFER" });
    mocks.invoiceFind.mockResolvedValue({ amount: 5_000_000n, paidAmount: 5_000_000n });
    const reversal = await reversePayment("original", "Nhập nhầm giao dịch");
    expect(mocks.invoiceUpdate.mock.calls[0][0].data.paidAmount).toBe(0n);
    expect(mocks.customerUpdate.mock.calls[0][0].data.prepaidBalance.decrement).toBe(500_000n);
    expect(reversal.amount).toBe(-5_500_000);
    expect(reversal.prepaidDelta).toBe(-500_000);
    expect(reversal.paymentChannel).toBe("BANK_TRANSFER");
    expect(mocks.auditCreate).toHaveBeenCalledOnce();
  });
  it("keeps old invoice allocations explicitly unknown during reversal", async () => {
    mocks.ledgerFind.mockResolvedValue({ id: "old", customerId: "c", invoiceId: "i", amount: 1_000_000n, prepaidDelta: null, reversedById: null, commissionAmount: 0n, period: "2026-09" });
    const reversal = await reversePayment("old", "Nhập nhầm giao dịch");
    expect(reversal.prepaidDelta).toBeNull();
    expect(mocks.customerUpdate).not.toHaveBeenCalled();
  });
});
