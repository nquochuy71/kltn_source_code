import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lock: vi.fn(), invoice: vi.fn(), customer: vi.fn(), contract: vi.fn(), payment: vi.fn(), create: vi.fn(), update: vi.fn(), upsert: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $transaction: async (run: (tx: unknown) => unknown) => run({
  $queryRaw: mocks.lock, invoice: { findUnique: mocks.invoice, create: mocks.create, update: mocks.update },
  customer: { findFirst: mocks.customer }, contract: { findFirst: mocks.contract }, vatDemoInvoice: { upsert: mocks.upsert }, auditLog: { create: mocks.audit },
  paymentLedger: { findFirst: mocks.payment },
}) } }));
import { saveWorkspaceDraft } from "../invoice-draft-service";
import { invoiceDraftSnapshotSchema } from "../invoice-draft";
import { confirmWorkspaceInvoice } from "../invoice-workflow-service";

const input = { invoiceId: "test-id", customerId: "c", sellerName: "", sellerTaxCode: "", sellerAddress: "", sellerPhone: "", sellerBankAccount: "", buyerAddress: "", description: "", issueDate: "2026-10-10", dueDate: "", period: "2026-10", amount: "5500000", vatPercent: 10, paymentMethod: "CK", referenceCode: "REF", note: "Draft note" };
describe("workspace drafts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoice.mockResolvedValue(null);
    mocks.customer.mockResolvedValue({ customerType: "DOANH_NGHIEP" });
    mocks.payment.mockResolvedValue(null);
    mocks.upsert.mockImplementation(async ({ create }) => create);
  });
  it("persists a draft without inventing an invoice date or payment deadline", async () => {
    await saveWorkspaceDraft({ ...input, issueDate: "", dueDate: "" }, "u");
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({ status: "DRAFT", issueDate: null, dueDate: null });
    expect(invoiceDraftSnapshotSchema.parse(mocks.upsert.mock.calls[0][0].create.snapshot).fields.issueDate).toBe("");
  });
  it("rejects confirmation with no date before accessing or changing the database", async () => {
    await expect(confirmWorkspaceInvoice({ ...input, buyerAddress: "Địa chỉ thử", description: "Dịch vụ thử", issueDate: "", dueDate: "" }, "u")).rejects.toThrow();
    expect(mocks.lock).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("saves incomplete details atomically, unposted, with a stable draft ID and no receipt", async () => {
    const result = await saveWorkspaceDraft(input, "u");
    expect(result).toMatchObject({ invoiceId: "test-id", status: "DRAFT", number: "DRAFT-test-id" });
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({ id: "test-id", status: "DRAFT", amount: 5_500_000n, dueDate: null, note: "Draft note", referenceCode: "REF" });
    expect(mocks.create.mock.calls[0][0].data).not.toHaveProperty("paidAmount");
    expect(invoiceDraftSnapshotSchema.parse(mocks.upsert.mock.calls[0][0].create.snapshot).fields.sellerTaxCode).toBe("");
    expect(mocks.audit.mock.calls[0][0].data.action).toBe("finance.invoice.createDraft");
  });
  it("updates the same draft on retry rather than allocating another invoice", async () => {
    mocks.invoice.mockResolvedValue({ customerId: "c", status: "DRAFT", paidAmount: 0n, number: "DRAFT-test-id" });
    await saveWorkspaceDraft(input, "u");
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.lock).toHaveBeenCalledTimes(2);
    expect(mocks.audit.mock.calls[0][0].data.action).toBe("finance.invoice.saveDraft");
  });
  it.each([{ status: "POSTED", paidAmount: 0n }, { status: "DRAFT", paidAmount: 1n }, { status: "DRAFT", paidAmount: 0n, deletedAt: new Date() }, { status: "DRAFT", paidAmount: 0n, currency: "USD" }])("cannot overwrite a protected invoice: %o", async (state) => {
    mocks.invoice.mockResolvedValue({ customerId: "c", ...state });
    await expect(saveWorkspaceDraft(input, "u")).rejects.toThrow();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("rejects deleted customers, invalid dates and client payment fields", async () => {
    mocks.customer.mockResolvedValue(null);
    await expect(saveWorkspaceDraft(input, "u")).rejects.toThrow("khách hàng");
    await expect(saveWorkspaceDraft({ ...input, paidAmount: "1" }, "u")).rejects.toThrow();
    await expect(saveWorkspaceDraft({ ...input, dueDate: "2026-02-31" }, "u")).rejects.toThrow();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("changes a saved draft's customer and classification, detaching the old contract and generation key", async () => {
    mocks.invoice.mockResolvedValue({ customerId: "old", contractId: "old-contract", generationKey: "old-key", status: "DRAFT", paidAmount: 0n, number: "INV-2026-000005" });
    mocks.customer.mockResolvedValue({ customerType: "HO_KINH_DOANH" });
    const result = await saveWorkspaceDraft(input, "u");
    expect(result.number).toBe("INV-2026-000005");
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ customerId: "c", customerType: "HO_KINH_DOANH", contractId: null, generationKey: null });
    expect(JSON.parse(mocks.audit.mock.calls[0][0].data.detail)).toMatchObject({ previousCustomerId: "old", customerId: "c", previousContractId: "old-contract", previousGenerationKey: "old-key" });
    expect(mocks.upsert.mock.calls[0][0].update).not.toHaveProperty("createdById");
  });
  it("rejects active receipts and the old customer's contract when reassigning a draft", async () => {
    mocks.invoice.mockResolvedValue({ customerId: "old", status: "DRAFT", paidAmount: 0n });
    mocks.payment.mockResolvedValue({ id: "receipt" });
    await expect(saveWorkspaceDraft(input, "u")).rejects.toThrow("chưa đảo");
    mocks.payment.mockResolvedValue(null); mocks.contract.mockResolvedValue(null);
    await expect(saveWorkspaceDraft({ ...input, contractId: "old-contract" }, "u")).rejects.toThrow("không thuộc khách hàng");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("validates a chosen contract belongs to this customer and preserves server-owned creator", async () => {
    mocks.contract.mockResolvedValue(null);
    await expect(saveWorkspaceDraft({ ...input, contractId: "other-contract" }, "u")).rejects.toThrow("không thuộc khách hàng");
    expect(mocks.create).not.toHaveBeenCalled();
    mocks.contract.mockResolvedValue({ id: "contract" });
    await saveWorkspaceDraft({ ...input, contractId: "contract", netAmount: "5000000" }, "u");
    expect(mocks.contract).toHaveBeenCalledWith({ where: { id: "contract", customerId: "c", deletedAt: null, status: "ACTIVE" }, select: { id: true } });
    expect(mocks.create.mock.calls[0][0].data.contractId).toBe("contract");
    expect(mocks.upsert.mock.calls[0][0].create.createdById).toBe("u");
    expect(mocks.upsert.mock.calls[0][0].update).not.toHaveProperty("createdById");
    expect(invoiceDraftSnapshotSchema.parse(mocks.upsert.mock.calls[0][0].create.snapshot).fields.netAmount).toBe("5000000");
  });
  it("releases the previous recurring key when a draft is moved to another period", async () => {
    mocks.invoice.mockResolvedValue({ customerId: "c", period: "2026-09", contractId: "contract", generationKey: "RECURRING:contract:2026-09", status: "DRAFT", paidAmount: 0n });
    await saveWorkspaceDraft(input, "u");
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({ period: "2026-10", generationKey: null });
    expect(JSON.parse(mocks.audit.mock.calls[0][0].data.detail)).toHaveProperty("previousPeriod", "2026-09");
  });
});
