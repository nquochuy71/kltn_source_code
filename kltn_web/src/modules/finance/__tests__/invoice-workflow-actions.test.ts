import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), user: vi.fn(), permission: vi.fn(), save: vi.fn(), reset: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: mocks.user } } }));
vi.mock("@/lib/rbac", () => ({ requirePermission: mocks.permission }));
vi.mock("../invoice-workflow-service", async (importOriginal) => {
  const original = await importOriginal<typeof import("../invoice-workflow-service")>();
  return { ...original, saveInvoiceDocument: mocks.save, resetInvoiceToDraft: mocks.reset };
});
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
import { confirmInvoiceAction, saveInvoiceDraftAction, resetInvoiceToDraftAction } from "../invoice-workflow-actions";
const input = { invoiceId: "i", sellerName: "Demo", sellerTaxCode: "0300000000", sellerAddress: "Địa chỉ demo", buyerAddress: "Địa chỉ demo", description: "Dịch vụ", issueDate: "2026-10-10", dueDate: "2026-10-25", period: "2026-10", paymentMethod: "CK", amount: "5500000", vatPercent: 10 };
describe("invoice editing and confirmation permissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "u", role: "CEO" } });
    mocks.user.mockResolvedValue({ id: "u", role: "FINANCE", active: true, deletedAt: null });
    mocks.permission.mockResolvedValue(undefined);
    mocks.save.mockResolvedValue({ id: "doc", status: "POSTED", number: "INV-2026-000001" });
    mocks.reset.mockResolvedValue({ invoiceId: "i", alreadyDraft: false });
  });
  it.each([false, true])("requires current database permission when confirm=%s", async (confirm) => {
    const result = await (confirm ? confirmInvoiceAction(input) : saveInvoiceDraftAction(input));
    expect(result.success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.invoice");
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ amount: "5500000" }), "u", confirm);
    expect(mocks.revalidate).toHaveBeenCalledWith("/finance");
    expect(mocks.revalidate).toHaveBeenCalledWith("/customers");
  });
  it("rejects missing, inactive, deleted or unauthorized users", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await confirmInvoiceAction(input)).success).toBe(false);
    mocks.auth.mockResolvedValue({ user: { id: "u" } });
    mocks.user.mockResolvedValue({ active: false });
    expect((await saveInvoiceDraftAction(input)).success).toBe(false);
    mocks.user.mockResolvedValue({ active: true, deletedAt: new Date() });
    expect((await confirmInvoiceAction(input)).success).toBe(false);
    mocks.user.mockResolvedValue({ id: "u", active: true, role: "FINANCE" });
    mocks.permission.mockRejectedValue(new Error("Không có quyền"));
    expect((await confirmInvoiceAction(input)).success).toBe(false);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("rejects client attempts to set paidAmount and invalid dates", async () => {
    expect((await confirmInvoiceAction({ ...input, paidAmount: "5500000" })).success).toBe(false);
    expect((await saveInvoiceDraftAction({ ...input, issueDate: "2026-02-31" })).success).toBe(false);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("requires fresh invoice permission to reset and revalidates the detail/report", async () => {
    expect((await resetInvoiceToDraftAction({ invoiceId: "i" })).success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.invoice");
    expect(mocks.reset).toHaveBeenCalledWith({ invoiceId: "i" }, "u");
    expect(mocks.revalidate).toHaveBeenCalledWith("/finance/invoices/i");
    mocks.reset.mockClear(); mocks.permission.mockRejectedValue(new Error("Không có quyền"));
    expect((await resetInvoiceToDraftAction({ invoiceId: "i" })).success).toBe(false);
    expect(mocks.reset).not.toHaveBeenCalled();
  });
  it("does not accept state/money/user overrides or inactive actors for reset", async () => {
    expect((await resetInvoiceToDraftAction({ invoiceId: "i", paidAmount: 0, status: "DRAFT" })).success).toBe(false);
    mocks.user.mockResolvedValue({ id: "u", active: false });
    expect((await resetInvoiceToDraftAction({ invoiceId: "i" })).success).toBe(false);
    expect(mocks.reset).not.toHaveBeenCalled();
  });
});
