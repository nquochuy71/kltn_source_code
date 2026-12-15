import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), user: vi.fn(), audit: vi.fn(), contracts: vi.fn(), services: vi.fn(), permission: vi.fn(), hasPermission: vi.fn(), invoice: vi.fn(), company: vi.fn(), customers: vi.fn(), save: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db", () => ({ prisma: { auditLog: { findFirst: mocks.audit }, contract: { findMany: mocks.contracts }, customerService: { findMany: mocks.services }, user: { findUnique: mocks.user }, invoice: { findFirst: mocks.invoice }, companyProfile: { findFirst: mocks.company }, customer: { findMany: mocks.customers } } }));
vi.mock("@/lib/rbac", () => ({ requirePermission: mocks.permission, hasEffectivePermission: mocks.hasPermission }));
vi.mock("../invoice-draft-service", () => ({ saveWorkspaceDraft: mocks.save }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
import { getInvoicePricingOptionsAction, getInvoiceWorkspaceAction, saveWorkspaceDraftAction } from "../invoice-workspace-actions";
const input = { invoiceId: "i", customerId: "c", sellerName: "", sellerTaxCode: "", sellerAddress: "", sellerPhone: "", sellerBankAccount: "", buyerAddress: "", description: "", issueDate: "2026-10-10", dueDate: "", period: "2026-10", amount: "1", vatPercent: 8, paymentMethod: "CK", referenceCode: "", note: "" };
describe("invoice workspace permissions and read-only new page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "u", role: "CEO" } });
    mocks.user.mockResolvedValue({ id: "u", role: "FINANCE", active: true, deletedAt: null });
    mocks.hasPermission.mockResolvedValue(true);
    mocks.permission.mockResolvedValue(undefined);
    mocks.company.mockResolvedValue(null);
    mocks.audit.mockResolvedValue(null);
    mocks.contracts.mockResolvedValue([]);
    mocks.services.mockResolvedValue([]);
    mocks.customers.mockResolvedValue([]);
    mocks.save.mockResolvedValue({ invoiceId: "i", status: "DRAFT" });
  });
  it("GET new page never creates a database draft or calls the save service", async () => {
    const result = await getInvoiceWorkspaceAction();
    expect(result.success && result.data.invoice).toBe(null);
    expect(mocks.invoice).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.view");
  });
  it("requires current DB write permission, not a stale session role, and validates payload", async () => {
    expect((await saveWorkspaceDraftAction(input)).success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.invoice");
    mocks.save.mockClear();
    expect((await saveWorkspaceDraftAction({ ...input, status: "POSTED" })).success).toBe(false);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("denies new-page creation without write access and rejects inactive users", async () => {
    mocks.hasPermission.mockResolvedValue(false);
    expect((await getInvoiceWorkspaceAction()).success).toBe(false);
    mocks.user.mockResolvedValue({ active: false });
    expect((await getInvoiceWorkspaceAction("i")).success).toBe(false);
    expect((await saveWorkspaceDraftAction(input)).success).toBe(false);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("can display a posted invoice without permitting edits or payments", async () => {
    mocks.hasPermission.mockResolvedValue(false);
    mocks.invoice.mockResolvedValue({ id: "i", status: "POSTED", amount: 1n, paidAmount: 0n, issueDate: new Date("2026-10-09T18:00:00Z"), dueDate: null, customer: { id: "c" } });
    const result = await getInvoiceWorkspaceAction("i");
    expect(result.success && result.data).toMatchObject({ canWrite: false, canPay: false, invoice: { amount: "1", paidAmount: "0", issueDate: "2026-10-10" } });
  });
  it("loads generated drafts with empty dates without inventing replacements", async () => {
    mocks.invoice.mockResolvedValue({ id: "i", status: "DRAFT", amount: 3_300_000n, paidAmount: 0n, issueDate: null, dueDate: null, period: "2026-10", customer: { id: "c" } });
    expect(await getInvoiceWorkspaceAction("i")).toMatchObject({ success: true, data: { invoice: { issueDate: "", dueDate: "", period: "2026-10" } } });
  });
  it("loads selectable customers for saved drafts, but keeps posted/view-only invoices restricted to their buyer", async () => {
    const buyer = { id: "c", name: "Current test buyer" }; const other = { id: "other", name: "Other test buyer" };
    mocks.invoice.mockResolvedValue({ id: "i", status: "DRAFT", amount: 1n, paidAmount: 0n, issueDate: new Date(), customer: buyer });
    mocks.customers.mockResolvedValue([buyer, other]);
    expect(await getInvoiceWorkspaceAction("i")).toMatchObject({ success: true, data: { customers: [buyer, other] } });
    mocks.customers.mockClear(); mocks.hasPermission.mockResolvedValue(false);
    expect(await getInvoiceWorkspaceAction("i")).toMatchObject({ success: true, data: { customers: [buyer] } });
    expect(mocks.customers).not.toHaveBeenCalled();
  });
  it("shows the authenticated DB actor on a new invoice and the original creator when reopened", async () => {
    mocks.user.mockResolvedValue({ id: "u", name: "Người đang đăng nhập", email: "current@example.invalid", role: "FINANCE", active: true });
    expect(await getInvoiceWorkspaceAction()).toMatchObject({ success: true, data: { creator: { id: "u", name: "Người đang đăng nhập" } } });
    mocks.invoice.mockResolvedValue({ id: "i", amount: 1n, paidAmount: 0n, issueDate: new Date(), customer: { id: "c" } });
    mocks.audit.mockResolvedValue({ userId: "original" });
    mocks.user.mockResolvedValueOnce({ id: "u", role: "FINANCE", active: true }).mockResolvedValueOnce({ id: "original", name: "Người lập ban đầu" });
    expect(await getInvoiceWorkspaceAction("i")).toMatchObject({ success: true, data: { creator: { id: "original", name: "Người lập ban đầu" } } });
  });
  it("returns effective contract prices and multiple choices without guessing a combined total", async () => {
    const contract = { id: "h1", contractCode: "HD-1", status: "ACTIVE", contractType: "DINH_KY", docType: "HOP_DONG", billingCycle: "THANG", effectiveAt: new Date("2026-01-01"), serviceStartAt: null, expireAt: null, serviceEndAt: null, terminationDate: null, recurringNetFee: 5_000_000n, netFee: 60_000_000n, grossFee: 64_800_000n, vatPercent: 8, currency: "VND", children: [] };
    mocks.contracts.mockResolvedValue([contract, { ...contract, id: "h2", contractCode: "HD-2", children: [{ recurringNetFee: 6_000_000n, vatPercent: 10, effectiveAt: new Date("2026-09-01"), signedAt: null, expireAt: null, serviceEndAt: null, terminationDate: null, accumulateToParent: false }] }, { ...contract, id: "future", effectiveAt: new Date("2027-01-01") }]);
    const result = await getInvoicePricingOptionsAction("c", "2026-10");
    expect(result.success && result.data).toMatchObject([{ contractId: "h1", netAmount: "5000000", vatPercent: 8 }, { contractId: "h2", netAmount: "6000000", vatPercent: 10 }]);
    expect(mocks.services).not.toHaveBeenCalled();
  });
  it("does not replace a missing contract with customer-service or catalog pricing", async () => {
    mocks.services.mockResolvedValue([{ id: "s", billingCycle: "THANG", negotiatedPrice: 3_000_000n, serviceCatalog: { name: "Dịch vụ thử", basePrice: 5_000_000n, vatPercent: 8, currency: "VND" } }]);
    expect(await getInvoicePricingOptionsAction("c", "2026-10")).toMatchObject({ success: true, data: [], blocked: [] });
    expect(mocks.services).not.toHaveBeenCalled();
  });
  it("does not offer a recurring contract's total as a cycle price when configuration is missing", async () => {
    mocks.contracts.mockResolvedValue([{ status: "ACTIVE", contractType: "DINH_KY", docType: "HOP_DONG", billingCycle: "THANG", serviceStartAt: new Date("2026-01-01"), effectiveAt: null, expireAt: null, serviceEndAt: null, terminationDate: null, recurringNetFee: null, netFee: 60_000_000n, children: [] }]);
    expect(await getInvoicePricingOptionsAction("c", "2026-10")).toMatchObject({ success: true, data: [] });
    expect(mocks.services).not.toHaveBeenCalled();
  });
  it("checks write permission before pricing queries and rejects malformed periods", async () => {
    expect((await getInvoicePricingOptionsAction("c", "2026-13")).success).toBe(false);
    mocks.permission.mockRejectedValue(new Error("Không có quyền"));
    expect((await getInvoicePricingOptionsAction("c", "2026-10")).success).toBe(false);
    expect(mocks.contracts).not.toHaveBeenCalled();
    expect(mocks.services).not.toHaveBeenCalled();
  });
  it("returns a readable message for legacy quarter periods without querying or rewriting them", async () => {
    expect(await getInvoicePricingOptionsAction("c", "2026-Q2")).toEqual({ success: false, error: "Kỳ phí hiện chỉ hỗ trợ theo tháng. Vui lòng chọn tháng để kiểm tra hợp đồng." });
    expect(mocks.contracts).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
