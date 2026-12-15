import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ auth: vi.fn(), user: vi.fn(), permission: vi.fn(), record: vi.fn(), reverse: vi.fn(), invoice: vi.fn(), audit: vi.fn(), createRequest: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: mocks.user }, invoice: { findUnique: mocks.invoice }, auditLog: { create: mocks.audit } } }));
vi.mock("@/lib/rbac", () => ({ requirePermission: mocks.permission }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../service", () => ({ recordPayment: mocks.record, getInvoices: vi.fn(), getPaymentLedgers: vi.fn(), createInvoice: vi.fn(), reversePayment: mocks.reverse, generateInvoicesFromContracts: vi.fn(), scanAndSendDunningEscalations: vi.fn() }));
vi.mock("../bank-transfer-service", () => ({ createInvoicePaymentRequest: mocks.createRequest }));
vi.mock("@/modules/ai/provider", () => ({ getConfiguredAiProvider: vi.fn() }));
vi.mock("@/modules/ai/settings", () => ({ getAiProviderSettings: vi.fn() }));
vi.mock("@/lib/email/resend", () => ({ sendTransactionalEmail: mocks.send }));
import { recordPaymentAction, reversePaymentAction, sendInvoiceReminderEmailAction } from "../actions";

const input = { customerId: "c", invoiceId: "i", amount: 2_000_000, paidDate: "2026-10-15", period: "2026-10", kind: "PAYMENT", paymentChannel: "BANK_TRANSFER", note: "Chứng từ thử nghiệm" };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("FINANCE_PUBLIC_PAYMENT_ORIGIN", "https://test-payments.example.invalid");
  vi.stubEnv("FINANCE_PAYMENT_LINK_SECRET", "test-only-public-payment-signing-key-32-characters");
  vi.stubEnv("FINANCE_PAYMENT_LINK_TTL_DAYS", "30");
  mocks.auth.mockResolvedValue({ user: { id: "u", role: "CEO" } });
  mocks.user.mockResolvedValue({ id: "u", role: "FINANCE", active: true, deletedAt: null });
  mocks.record.mockResolvedValue({ id: "receipt-test", amount: 2_000_000 });
  mocks.reverse.mockResolvedValue({ id: "reversal-test", amount: -2_000_000 });
  mocks.invoice.mockResolvedValue({ id: "i", status: "POSTED", isOpening: false, amount: 7_000_000n, paidAmount: 2_000_000n, period: "2026-10", customer: { name: "Demo <script>" } });
  mocks.createRequest.mockResolvedValue({ id: "request-1", amount: "5000000" });
  mocks.send.mockResolvedValue({ sent: true });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("payment reversal with live payment access", () => {
  const reason = "Ghi nhầm khoản thu";

  it.each(["CEO", "FINANCE", "ACCOUNTANT"])("does not let the %s role bypass denied payment permission", async (role) => {
    mocks.auth.mockResolvedValue({ user: { id: "u", role } });
    mocks.user.mockResolvedValue({ id: "u", role, active: true, deletedAt: null });
    mocks.permission.mockRejectedValue(new Error("Không có quyền finance.payment"));

    expect(await reversePaymentAction("receipt-test", reason)).toEqual({ success: false, error: "Không có quyền finance.payment" });
    expect(mocks.permission).toHaveBeenCalledWith("u", role, "finance.payment");
    expect(mocks.reverse).not.toHaveBeenCalled();
  });

  it("uses the current DB role and actor instead of the old CEO session", async () => {
    expect((await reversePaymentAction("receipt-test", reason)).success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.payment");
    expect(mocks.reverse).toHaveBeenCalledWith("receipt-test", reason, "u");
  });

  it("accepts payment permission granted to a role outside the former hardcoded list", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "u", role: "SALES" } });
    mocks.user.mockResolvedValue({ id: "u", role: "SALES", active: true, deletedAt: null });

    expect((await reversePaymentAction("receipt-test", reason)).success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith("u", "SALES", "finance.payment");
    expect(mocks.reverse).toHaveBeenCalledOnce();
  });

  it.each([null, { user: { role: "CEO" } }])("rejects missing authentication or identity before reversing", async (session) => {
    mocks.auth.mockResolvedValue(session);

    expect((await reversePaymentAction("receipt-test", reason)).success).toBe(false);
    expect(mocks.permission).not.toHaveBeenCalled();
    expect(mocks.reverse).not.toHaveBeenCalled();
  });

  it.each([null, { id: "u", role: "FINANCE", active: false, deletedAt: null }, { id: "u", role: "FINANCE", active: true, deletedAt: new Date() }])("rejects missing, disabled or deleted accounts before reversing", async (user) => {
    mocks.user.mockResolvedValue(user);

    expect((await reversePaymentAction("receipt-test", reason)).success).toBe(false);
    expect(mocks.permission).not.toHaveBeenCalled();
    expect(mocks.reverse).not.toHaveBeenCalled();
  });

  it("checks permission again after a previous successful reversal", async () => {
    expect((await reversePaymentAction("first-receipt", reason)).success).toBe(true);
    mocks.reverse.mockClear();
    mocks.permission.mockRejectedValue(new Error("Quyền đã bị thu hồi"));

    expect((await reversePaymentAction("next-receipt", reason)).success).toBe(false);
    expect(mocks.permission).toHaveBeenCalledTimes(2);
    expect(mocks.reverse).not.toHaveBeenCalled();
  });
});

describe("actual receipt channel, independent of invoice print metadata", () => {
  it.each(["CASH", "BANK_TRANSFER"])("persists explicit %s and current DB actor", async (paymentChannel) => {
    expect((await recordPaymentAction({ ...input, paymentChannel })).success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.payment");
    expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ paymentChannel, kind: "PAYMENT", recordedById: "u" }));
  });
  it.each([undefined, "", "TM/CK", "UNSPECIFIED"])("rejects missing/ambiguous channel %s", async (paymentChannel) => {
    expect((await recordPaymentAction({ ...input, paymentChannel })).success).toBe(false);
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("derives classification from allocation instead of trusting a misleading prepaid selection", async () => {
    await recordPaymentAction({ ...input, kind: "PREPAID" });
    expect(mocks.record).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "PAYMENT" }));
    await recordPaymentAction({ ...input, invoiceId: "" });
    expect(mocks.record).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "PREPAID", invoiceId: undefined }));
    mocks.record.mockClear();
    expect((await recordPaymentAction({ ...input, kind: "REVERSAL" })).success).toBe(false);
    expect(mocks.record).not.toHaveBeenCalled();
  });
});

describe("reminder email with live payment access", () => {
  const email = { invoiceId: "i", toEmail: "demo@example.invalid", message: "Nhắc phí thử nghiệm <img src=x>" };
  it("adds a signed button and plain-text link, without sending a fixed-amount QR", async () => {
    expect((await sendInvoiceReminderEmailAction(email)).success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.payment");
    expect(mocks.createRequest).toHaveBeenCalledWith("i", "u");
    const body = mocks.send.mock.calls[0][0];
    expect(body.html).toContain("Xem công nợ và thanh toán");
    expect(body.text).toContain("https://test-payments.example.invalid/pay/invoices/");
    expect(body.html).not.toContain("<img");
    expect(body.html).not.toContain("<script>");
    expect(body.text).toContain("5.000.000");
    expect(body.text).toContain("Không chuyển tiền thật");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "finance.invoice.reminder_email_sent" }) }));
  });
  it.each(["DRAFT", "PAID"])("does not send reminders for %s invoices", async (status) => {
    mocks.invoice.mockResolvedValue({ id: "i", status: status === "DRAFT" ? "DRAFT" : "POSTED", amount: 7_000_000n, paidAmount: status === "PAID" ? 7_000_000n : 0n, customer: { name: "Demo" } });
    expect((await sendInvoiceReminderEmailAction(email)).success).toBe(false);
    expect(mocks.createRequest).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("requires a public HTTPS origin before creating a request or sending a broken localhost link", async () => {
    vi.stubEnv("FINANCE_PUBLIC_PAYMENT_ORIGIN", "http://localhost:3000");
    expect((await sendInvoiceReminderEmailAction(email)).success).toBe(false);
    expect(mocks.createRequest).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each([null, { id: "u", active: false }, { id: "u", active: true, deletedAt: new Date() }])("blocks inactive/missing users before either mutation", async (user) => {
    mocks.user.mockResolvedValue(user);
    expect((await recordPaymentAction(input)).success).toBe(false);
    expect((await sendInvoiceReminderEmailAction(email)).success).toBe(false);
    expect(mocks.record).not.toHaveBeenCalled(); expect(mocks.createRequest).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("blocks revoked permissions, invalid input and gateway failure", async () => {
    expect((await sendInvoiceReminderEmailAction({ ...email, toEmail: "invalid" })).success).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.permission.mockRejectedValueOnce(new Error("Không có quyền"));
    expect((await sendInvoiceReminderEmailAction(email)).success).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.send.mockResolvedValue({ sent: false, reason: "Gateway thử nghiệm chưa cấu hình" });
    expect((await sendInvoiceReminderEmailAction(email)).success).toBe(false);
  });
});
