import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), actor: vi.fn(), permission: vi.fn(), canPay: vi.fn(), config: vi.fn(), create: vi.fn(), status: vi.fn(), list: vi.fn(), reconcile: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: mocks.actor } } }));
vi.mock("@/lib/rbac", () => ({ requirePermission: mocks.permission, hasEffectivePermission: mocks.canPay }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("../bank-transfer-config", () => ({ getSePayTestConfig: mocks.config }));
vi.mock("../bank-transfer-service", () => ({ createInvoicePaymentRequest: mocks.create, getInvoiceTransferStatus: mocks.status, listBankTransfers: mocks.list, reconcileBankTransfer: mocks.reconcile }));
import { createInvoicePaymentRequestAction, getBankTransferSetupAction, getBankTransfersAction, getInvoiceTransferStatusAction, reconcileBankTransferAction } from "../bank-transfer-actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "u", role: "CEO" } });
  // Use the current DB role, not the session's stale role.
  mocks.actor.mockResolvedValue({ id: "u", role: "FINANCE", active: true, deletedAt: null });
  mocks.config.mockReturnValue({ environment: "TEST", bankName: "MBBank", accountNumber: "TEST123456", holderName: "TEST COMPANY", apiKey: "never-expose-this-key" });
  mocks.canPay.mockResolvedValue(true);
  mocks.create.mockResolvedValue({ code: "KL0123456789ABCDEF" });
  mocks.status.mockResolvedValue({ status: "POSTED", remaining: "4000000" });
  mocks.list.mockResolvedValue([]);
  mocks.reconcile.mockResolvedValue({ status: "RECORDED" });
});

describe("bank transfer live authorization and strict inputs", () => {
  it("never returns webhook credentials to the client", async () => {
    const result = await getBankTransferSetupAction();
    expect(result.success).toBe(true);
    expect(JSON.stringify(result)).not.toContain("never-expose-this-key");
    if (result.success) expect(result.data).toEqual(expect.objectContaining({ ready: true, canReconcile: true, environment: "TEST" }));
  });
  it("provides safe setup feedback when test integration is disabled", async () => {
    mocks.config.mockImplementation(() => { throw new Error("Test chưa bật"); });
    const result = await getBankTransferSetupAction();
    expect(result).toEqual({ success: true, data: { ready: false, environment: "TEST", reason: "Test chưa bật", canReconcile: true } });
  });
  it("checks the current account and finance.payment before creating a QR", async () => {
    expect((await createInvoicePaymentRequestAction({ invoiceId: "i" })).success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.payment");
    expect(mocks.create).toHaveBeenCalledWith("i", "u");
  });
  it.each([null, { id: "u", role: "FINANCE", active: false, deletedAt: null }, { id: "u", role: "FINANCE", active: true, deletedAt: new Date() }])("blocks missing/inactive/deleted accounts", async (actor) => {
    mocks.actor.mockResolvedValue(actor);
    expect((await createInvoicePaymentRequestAction({ invoiceId: "i" })).success).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("blocks users without finance.payment, even if their session says CEO", async () => {
    mocks.permission.mockRejectedValue(new Error("Không có quyền"));
    expect((await reconcileBankTransferAction({ transferId: "t", invoiceId: "i", note: "Đã xác minh" })).success).toBe(false);
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });
  it("reads status and transfer list with finance.view", async () => {
    await getInvoiceTransferStatusAction({ invoiceId: "i" });
    await getBankTransfersAction();
    expect(mocks.permission).toHaveBeenNthCalledWith(1, "u", "FINANCE", "finance.view");
    expect(mocks.permission).toHaveBeenNthCalledWith(2, "u", "FINANCE", "finance.view");
  });
  it("rejects extra client-supplied money/customer fields and short reconciliation notes", async () => {
    expect((await createInvoicePaymentRequestAction({ invoiceId: "i", amount: 1 })).success).toBe(false);
    expect((await reconcileBankTransferAction({ transferId: "t", invoiceId: "i", note: "ok" })).success).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });
  it("revalidates related views after a successful reconciliation", async () => {
    expect((await reconcileBankTransferAction({ transferId: "t", invoiceId: "i", note: "Đã xác minh khách hàng" })).success).toBe(true);
    expect(mocks.reconcile).toHaveBeenCalledWith({ transferId: "t", invoiceId: "i", note: "Đã xác minh khách hàng" }, "u");
    expect(mocks.revalidate).toHaveBeenCalledWith("/finance");
    expect(mocks.revalidate).toHaveBeenCalledWith("/finance/invoices/i");
  });
});
