import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ lock: vi.fn(), find: vi.fn(), upsert: vi.fn(), update: vi.fn(), audit: vi.fn(), payment: vi.fn(), documentUpdate: vi.fn(), cancelRequests: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $transaction: async (run: (tx: unknown) => unknown) => run({
  $queryRaw: mocks.lock, invoice: { findFirst: mocks.find, update: mocks.update },
  vatDemoInvoice: { upsert: mocks.upsert, update: mocks.documentUpdate }, paymentLedger: { findFirst: mocks.payment }, auditLog: { create: mocks.audit },
  financePaymentRequest: { updateMany: mocks.cancelRequests },
}) } }));
import { saveInvoiceDocument, resetInvoiceToDraft } from "../invoice-workflow-service";
import { buildInvoiceDataSnapshot } from "../invoice-data";
import { invoiceBusinessDate, invoiceDocumentInputSchema } from "../invoice-workflow";

const input = { invoiceId: "i", sellerName: "Bên bán demo", sellerTaxCode: "0300000000", sellerAddress: "Địa chỉ demo", buyerAddress: "Địa chỉ demo", description: "Dịch vụ kế toán", issueDate: "2026-10-10", dueDate: "2026-10-25", period: "2026-10", amount: "5500000", vatPercent: 10, paymentMethod: "CK" as const };
const invoice = { id: "i", customerId: "c", contractId: null, number: "DRAFT-i", amount: 5_500_000n, paidAmount: 0n, vatPercent: 10, period: "2026-10", issueDate: new Date("2026-10-10"), dueDate: new Date("2026-10-25"), status: "DRAFT", customer: { name: "Khách demo", taxCode: "0310000000" }, vatDemo: null };

describe("one invoice draft -> confirm -> payment workflow", () => {
  it("saves the optional electronic date separately without changing the document date", async () => {
    await saveInvoiceDocument({ ...input, taxInvoiceDate: "2026-11-20" }, "u", true);
    expect(mocks.upsert.mock.calls[0][0].create.snapshot).toMatchObject({ issueDate: "2026-10-10", taxInvoiceDate: "2026-11-20" });
    expect(mocks.update.mock.calls[0][0].data.issueDate).toEqual(new Date("2026-10-10"));
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.find.mockResolvedValue(invoice);
    mocks.lock.mockResolvedValue([{ maximum: 4 }]);
    mocks.upsert.mockImplementation(async ({ create }) => create);
    mocks.payment.mockResolvedValue(null);
  });
  it("saves an editable draft without posting or allocating a final number", async () => {
    const result = await saveInvoiceDocument({ ...input, amount: "6600000" }, "u");
    expect(result.status).toBe("DRAFT");
    expect(mocks.lock).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "i" }, data: expect.objectContaining({ amount: 6_600_000n, number: "DRAFT-i" }) });
    expect(mocks.update.mock.calls[0][0].data).not.toHaveProperty("status");
    expect(mocks.audit.mock.calls[0][0].data.action).toBe("finance.invoice.saveDraft");
  });
  it("atomically freezes VAT and confirms the receivable with a sequential invoice number", async () => {
    const result = await saveInvoiceDocument(input, "u", true);
    expect(result).toEqual(expect.objectContaining({ status: "POSTED", number: "INV-2026-000005" }));
    expect(mocks.lock).toHaveBeenCalledTimes(3);
    expect(mocks.upsert.mock.calls[0][0].create.snapshot).toEqual(expect.objectContaining({ gross: "5500000", net: "5000000", vat: "500000", receivableNumber: result.number }));
    expect(mocks.update.mock.calls[0][0].data).toEqual(expect.objectContaining({ status: "POSTED", sentById: "u", sentAt: expect.any(Date) }));
    expect(mocks.update.mock.calls[0][0].data).not.toHaveProperty("paidAmount");
    expect(mocks.audit.mock.calls[0][0].data.action).toBe("finance.invoice.confirm");
  });
  it.each(["POSTED"])("cannot repost or rewrite a confirmed %s invoice", async (status) => {
    mocks.find.mockResolvedValue({ ...invoice, status, number: "INV-2026-000005", vatDemo: { id: "doc" } });
    await expect(saveInvoiceDocument({ ...input, amount: "1" }, "u", true)).resolves.toEqual(expect.objectContaining({ id: "doc", alreadyConfirmed: true }));
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("does not rewrite a posted legacy document without a saved snapshot", async () => {
    mocks.find.mockResolvedValue({ ...invoice, status: "POSTED", number: "INV-OLD", paidAmount: 2_000_000n });
    await expect(saveInvoiceDocument(input, "u", true)).rejects.toThrow("Không được sửa");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.lock).toHaveBeenCalledTimes(1);
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("does not silently accept altered amounts for a legacy document", async () => {
    mocks.find.mockResolvedValue({ ...invoice, status: "POSTED" });
    await expect(saveInvoiceDocument({ ...input, amount: "1" }, "u")).rejects.toThrow("Không được sửa");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("rejects missing invoices, opening balances and drafts with receipts", async () => {
    mocks.find.mockResolvedValue(null);
    await expect(saveInvoiceDocument(input, "u")).rejects.toThrow("Không tìm thấy");
    mocks.find.mockResolvedValue({ ...invoice, isOpening: true });
    await expect(saveInvoiceDocument(input, "u")).rejects.toThrow("đầu kỳ");
    mocks.find.mockResolvedValue({ ...invoice, paidAmount: 1n });
    await expect(saveInvoiceDocument(input, "u")).rejects.toThrow("đã có thanh toán");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("validates dates, amounts, rates and unexpected fields before database access", async () => {
    for (const raw of [{ ...input, issueDate: "2026-02-31" }, { ...input, dueDate: "2026-10-09" }, { ...input, amount: "-1" }, { ...input, vatPercent: 3 }, { ...input, paidAmount: 5 }]) {
      expect(invoiceDocumentInputSchema.safeParse(raw).success).toBe(false);
      await expect(saveInvoiceDocument(raw, "u")).rejects.toThrow();
    }
    expect(mocks.lock).not.toHaveBeenCalled();
  });
  it("uses Vietnam calendar dates for stored UTC timestamps", () => {
    expect(invoiceBusinessDate(new Date("2026-10-09T17:00:00Z"))).toBe("2026-10-10");
  });
  it("does not confirm a stale client's details after another editor has changed the customer", async () => {
    await expect(saveInvoiceDocument({ ...input, customerId: "other" }, "u", true)).rejects.toThrow("vừa được thay đổi");
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("reuses a reserved number on re-confirmation and rejects changing its year", async () => {
    mocks.find.mockResolvedValue({ ...invoice, number: "INV-2026-000005" });
    expect((await saveInvoiceDocument(input, "u", true)).number).toBe("INV-2026-000005");
    expect(mocks.lock).toHaveBeenCalledTimes(1);
    await expect(saveInvoiceDocument({ ...input, issueDate: "2027-01-01", dueDate: "2027-01-15", period: "2027-01" }, "u", true)).rejects.toThrow("cùng năm");
  });
  it.each(["POSTED"])("resets an unpaid %s invoice, preserving its number, creator and posting history", async (status) => {
    const snapshot = buildInvoiceDataSnapshot({ ...input, sellerPhone: "", sellerBankAccount: "" }, invoice);
    mocks.find.mockResolvedValue({ ...invoice, status, number: "INV-2026-000005", sentById: "original", vatDemo: { id: "doc", snapshot, createdById: "original" } });
    expect(await resetInvoiceToDraft({ invoiceId: "i" }, "u")).toMatchObject({ alreadyDraft: false });
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "i" }, data: { status: "DRAFT", sentAt: null, sentById: null, paidDate: null } });
    expect(mocks.cancelRequests).toHaveBeenCalledWith({ where: { invoiceId: "i", status: "OPEN" }, data: { status: "CANCELLED" } });
    expect(mocks.documentUpdate.mock.calls[0][0].data).toEqual({ snapshot: { version: 1, kind: "DRAFT_FORM", fields: expect.objectContaining({ customerId: "c", netAmount: "5000000", amount: "5500000", dueDate: "2026-10-25" }) } });
    expect(mocks.audit.mock.calls[0][0].data).toMatchObject({ userId: "u", action: "finance.invoice.resetToDraft" });
    expect(JSON.parse(mocks.audit.mock.calls[0][0].data.detail).previousSnapshot).toEqual(snapshot);
    expect(mocks.payment).toHaveBeenCalledWith({ where: { invoiceId: "i", kind: { not: "REVERSAL" }, reversedById: null }, select: { id: true } });
  });
  it("rejects paid states and active receipts even when the paid balance is inconsistent", async () => {
    for (const values of [{ status: "POSTED", paidAmount: 1n }, { status: "POSTED", paidAmount: 5_500_000n }]) {
      mocks.find.mockResolvedValue({ ...invoice, ...values });
      await expect(resetInvoiceToDraft({ invoiceId: "i" }, "u")).rejects.toThrow("thanh toán");
    }
    mocks.find.mockResolvedValue({ ...invoice, status: "POSTED" }); mocks.payment.mockResolvedValue({ id: "receipt" });
    await expect(resetInvoiceToDraft({ invoiceId: "i" }, "u")).rejects.toThrow("chưa được đảo");
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.documentUpdate).not.toHaveBeenCalled();
  });
  it.each(["PUBLISHING", "UNKNOWN", "ISSUED"])("blocks draft reset after MISA %s independently of payments", async (status) => {
    mocks.find.mockResolvedValue({ ...invoice, status: "POSTED", misaIssue: { status, attemptedAt: new Date() } });
    await expect(resetInvoiceToDraft({ invoiceId: "i" }, "u")).rejects.toThrow("đã gửi MISA");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("is idempotent for drafts and rejects missing/opening/foreign-currency/corrupt invoices", async () => {
    expect(await resetInvoiceToDraft({ invoiceId: "i" }, "u")).toMatchObject({ alreadyDraft: true });
    for (const row of [null, { ...invoice, isOpening: true }, { ...invoice, currency: "USD" }, { ...invoice, status: "POSTED", vatDemo: { snapshot: {} } }]) {
      mocks.find.mockResolvedValue(row);
      await expect(resetInvoiceToDraft({ invoiceId: "i" }, "u")).rejects.toThrow();
    }
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
});
