import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InvoiceDraftInput } from "../invoice-draft";

const mocks = vi.hoisted(() => ({ contracts: vi.fn(), invoice: vi.fn(), write: vi.fn() }));
const db = vi.hoisted(() => ({ contract: { findMany: mocks.contracts }, invoice: { findUnique: mocks.invoice }, $queryRaw: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { ...db, $transaction: async (run: (tx: unknown) => unknown) => run(db) } }));
vi.mock("../invoice-draft-service", () => ({ saveWorkspaceDraft: mocks.write }));
import { assertInvoiceContractPricing, getInvoiceContractPricing } from "../invoice-contract-pricing";
import { confirmWorkspaceInvoice } from "../invoice-workflow-service";

const contract = {
  id: "h", customerId: "c", contractCode: "HD-01", status: "ACTIVE", docType: "HOP_DONG", contractType: "DINH_KY",
  billingCycle: "THANG", serviceType: "Kế toán thuế", recurringNetFee: 1_000_000n, netFee: 12_000_000n,
  grossFee: 12_960_000n, vatPercent: 8, currency: "VND", effectiveAt: new Date("2026-01-01T00:00:00+07:00"),
  serviceStartAt: null, expireAt: null, serviceEndAt: null, terminationDate: null, items: [], children: [],
};
const input = {
  invoiceId: "i", customerId: "c", contractId: "h", period: "2026-11", amount: "1080000", netAmount: "1000000", vatPercent: 8,
  issueDate: "2026-11-20", dueDate: "2026-12-05", buyerAddress: "Địa chỉ thử", description: "Kế toán thuế kỳ 2026-11",
  sellerName: "", sellerTaxCode: "", sellerAddress: "", sellerPhone: "", sellerBankAccount: "", paymentMethod: "CK", note: "", referenceCode: "",
} as InvoiceDraftInput;

beforeEach(() => { vi.clearAllMocks(); mocks.contracts.mockResolvedValue([contract]); mocks.invoice.mockResolvedValue(null); });

describe("contract-backed invoice pricing", () => {
  it("uses the agreed period fee, never the annual contract total", async () => {
    expect(await getInvoiceContractPricing("c", "2026-11")).toMatchObject({ options: [{ contractId: "h", netAmount: "1000000", vatPercent: 8 }], blocked: [] });
    expect(await assertInvoiceContractPricing(input)).toMatchObject({ contractId: "h" });
    expect(mocks.contracts.mock.calls[0][0].where).toMatchObject({ customerId: "c", status: "ACTIVE", docType: "HOP_DONG", deletedAt: null });
  });
  it("explains missing configuration and a period outside the billing cycle", async () => {
    mocks.contracts.mockResolvedValue([{ ...contract, recurringNetFee: null }, { ...contract, id: "q", billingCycle: "QUY" }]);
    const result = await getInvoiceContractPricing("c", "2026-11");
    expect(result.options).toEqual([]);
    expect(result.blocked).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "h", reason: expect.stringContaining("Chưa cấu hình phí mỗi kỳ") }),
      expect.objectContaining({ id: "q", reason: expect.stringContaining("Chưa đến kỳ") }),
    ]));
  });
  it.each([null, "other-customers-contract"])("rejects an absent or ineligible contract: %s", async contractId => {
    await expect(assertInvoiceContractPricing({ ...input, contractId })).rejects.toThrow();
  });
  it.each([{ netAmount: "2000000", amount: "2160000" }, { vatPercent: 10, amount: "1100000" }, { amount: "1" }])("rejects client-side price/VAT changes: %o", async patch => {
    await expect(assertInvoiceContractPricing({ ...input, ...patch })).rejects.toThrow("không khớp");
  });
  it("rejects stale agreed fees on confirmation before persisting anything", async () => {
    mocks.contracts.mockResolvedValue([{ ...contract, recurringNetFee: 2_000_000n }]);
    await expect(confirmWorkspaceInvoice(input, "actor")).rejects.toThrow("không khớp");
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("does not post a new manual invoice without an agreed contract", async () => {
    await expect(confirmWorkspaceInvoice({ ...input, contractId: null }, "actor")).rejects.toThrow("chọn hợp đồng");
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("rejects service content unrelated to the selected contract", async () => {
    await expect(assertInvoiceContractPricing({ ...input, description: "Dịch vụ tự nhập" })).rejects.toThrow("Nội dung dịch vụ");
  });
  it("uses the latest effective replacement appendix instead of an older one", async () => {
    const appendix = { ...contract, accumulateToParent: false, signedAt: null };
    mocks.contracts.mockResolvedValue([{ ...contract, contractType: "VU_VIEC", children: [
      { ...appendix, id: "old", effectiveAt: new Date("2026-05-01"), netFee: 2_000_000n },
      { ...appendix, id: "new", effectiveAt: new Date("2026-10-01"), netFee: 3_000_000n },
    ] }]);
    expect(await getInvoiceContractPricing("c", "2026-11")).toMatchObject({ options: [{ netAmount: "3000000" }], blocked: [] });
  });
  it("requires configured VAT for one-off work instead of assuming eight percent", async () => {
    mocks.contracts.mockResolvedValue([{ ...contract, contractType: "VU_VIEC", vatPercent: null }]);
    expect(await getInvoiceContractPricing("c", "2026-11")).toMatchObject({ options: [], blocked: [{ reason: expect.stringContaining("thuế suất") }] });
  });
  it("uses the one-off agreed amount, and does not silently combine mixed VAT lines", async () => {
    mocks.contracts.mockResolvedValue([{ ...contract, contractType: "VU_VIEC", netFee: 3_000_000n }]);
    expect(await getInvoiceContractPricing("c", "2026-11")).toMatchObject({ options: [{ netAmount: "3000000" }] });
    mocks.contracts.mockResolvedValue([{ ...contract, contractType: "VU_VIEC", items: [{ unit: "Gói", newVatPercent: 10 }] }]);
    expect(await getInvoiceContractPricing("c", "2026-11")).toMatchObject({ options: [], blocked: [{ reason: expect.stringContaining("thuế suất khác") }] });
  });
});
