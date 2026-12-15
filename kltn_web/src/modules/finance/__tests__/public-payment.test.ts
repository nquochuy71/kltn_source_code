import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ find: vi.fn(), config: vi.fn(), qr: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { financePaymentRequest: { findUnique: mocks.find } } }));
vi.mock("../bank-transfer-config", () => ({ getSePayTestConfig: mocks.config, buildSePayQrUrl: mocks.qr }));
import { createPublicPaymentUrl, paymentLinkOrigin, signPublicPaymentToken, verifyPublicPaymentToken } from "../public-payment-token";
import { PublicPaymentUnavailable, readPublicInvoicePayment } from "../public-payment-service";
import { GET } from "@/app/api/public/invoice-payments/[token]/route";
import { buildInvoiceReminderEmail } from "../reminder-email";

const key = "test-only-public-link-signing-key-not-a-credential";
const sentAt = new Date("2026-10-14T00:00:00Z");
function request() {
  return {
    status: "OPEN", code: "KL0123456789ABCDEF", customerId: "test-customer", invoiceAmount: 7_000_000n,
    invoiceSentAt: sentAt, bankName: "MBBank", accountNumber: "TEST123456",
    invoice: { number: "INV-TEST-001", amount: 7_000_000n, paidAmount: 0n, dueDate: new Date("2026-10-26"),
      status: "POSTED", customerId: "test-customer", sentAt, deletedAt: null, isOpening: false, currency: "VND",
      customer: { name: "Khách hàng thử nghiệm", deletedAt: null } },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("FINANCE_PAYMENT_LINK_SECRET", key);
  vi.stubEnv("FINANCE_PAYMENT_LINK_TTL_DAYS", "30");
  vi.stubEnv("FINANCE_PUBLIC_PAYMENT_ORIGIN", "https://test-payments.example.invalid");
  mocks.find.mockResolvedValue(request());
  mocks.config.mockReturnValue({ bankName: "MBBank", accountNumber: "TEST123456", holderName: "TEST ONLY", apiKey: "never-expose" });
  mocks.qr.mockImplementation((_config, { amount, code }) => `https://vietqr.app/img?amount=${amount}&des=${code}`);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("signed invoice-only payment access", () => {
  it("signs a request without including debt, customer details or bank credentials", () => {
    const token = signPublicPaymentToken("request-1");
    expect(verifyPublicPaymentToken(token)?.requestId).toBe("request-1");
    expect(createPublicPaymentUrl("request-1")).toBe(`https://test-payments.example.invalid/pay/invoices/${token}`);
    expect(JSON.parse(Buffer.from(token.split("~")[0], "base64url").toString())).toEqual({ v: 1, requestId: "request-1", exp: expect.any(Number) });
  });
  it("expires independently of invoice due dates and rejects modified signatures before DB access", async () => {
    const token = signPublicPaymentToken("request-1", Date.now() - 31 * 86400000);
    expect(verifyPublicPaymentToken(token)).toBeNull();
    const valid = signPublicPaymentToken("request-1");
    const [payload, signature] = valid.split("~");
    const altered = `${payload}~${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
    for (const bad of ["request-1", "x".repeat(1025), token, altered]) await expect(readPublicInvoicePayment(bad)).rejects.toBeInstanceOf(PublicPaymentUnavailable);
    expect(mocks.find).not.toHaveBeenCalled();
  });
  it("rejects a token with valid structure but a different signing purpose", async () => {
    const payload = signPublicPaymentToken("request-1").split("~")[0];
    const signature = createHmac("sha256", key).update("password-reset:" + payload).digest("base64url");
    await expect(readPublicInvoicePayment(`${payload}~${signature}`)).rejects.toBeInstanceOf(PublicPaymentUnavailable);
    expect(mocks.find).not.toHaveBeenCalled();
  });
  it.each(["http://localhost:3000", "https://localhost", "https://127.0.0.1", "https://example.invalid/path", "https://user:password@example.invalid", "javascript:alert(1)"])("refuses non-public or non-origin payment base %s", (origin) => {
    vi.stubEnv("FINANCE_PUBLIC_PAYMENT_ORIGIN", origin);
    expect(() => paymentLinkOrigin()).toThrow();
  });
  it("uses the existing AUTH_SECRET when a dedicated link key is absent", () => {
    vi.stubEnv("FINANCE_PAYMENT_LINK_SECRET", ""); vi.stubEnv("AUTH_SECRET", key);
    expect(verifyPublicPaymentToken(signPublicPaymentToken("request-1"))?.requestId).toBe("request-1");
    vi.stubEnv("AUTH_SECRET", "short");
    expect(() => signPublicPaymentToken("request-1")).toThrow("32");
  });
});

describe("live balance and QR, read-only public GET", () => {
  it("the same link moves from 7m to a 5m QR after a partial payment, then hides QR after settlement", async () => {
    const record = request(); mocks.find.mockResolvedValue(record);
    const token = signPublicPaymentToken("request-1");
    expect((await readPublicInvoicePayment(token)).remaining).toBe("7000000");
    record.invoice.paidAmount = 2_000_000n; record.invoice.status = "PARTIAL";
    const partial = await readPublicInvoicePayment(token);
    expect(partial.remaining).toBe("5000000");
    expect(partial.qr?.url).toContain("amount=5000000");
    record.invoice.paidAmount = 7_000_000n; record.invoice.status = "PAID";
    mocks.config.mockImplementation(() => { throw new Error("integration disabled"); });
    const paid = await readPublicInvoicePayment(token);
    expect(paid).toMatchObject({ state: "PAID", remaining: "0", qr: null });
    expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "request-1" } }));
    expect(JSON.stringify(paid)).not.toMatch(/never-expose|customerId|sentAt|TEST123456/);
  });
  it.each([
    (record: ReturnType<typeof request>) => { record.status = "CANCELLED"; },
    (record: ReturnType<typeof request>) => { record.invoice.status = "DRAFT"; },
    (record: ReturnType<typeof request>) => { record.invoice.customerId = "different-customer"; },
    (record: ReturnType<typeof request>) => { record.invoice.amount += 1n; },
    (record: ReturnType<typeof request>) => { record.invoice.sentAt = new Date("2026-10-15"); },
    (record: ReturnType<typeof request>) => { Object.assign(record.invoice, { deletedAt: new Date() }); },
    (record: ReturnType<typeof request>) => { Object.assign(record.invoice.customer, { deletedAt: new Date() }); },
    (record: ReturnType<typeof request>) => { record.invoice.currency = "USD"; },
    (record: ReturnType<typeof request>) => { record.invoice.isOpening = true; },
  ])("revokes stale, ineligible or reassigned invoices", async (change) => {
    const record = request(); change(record); mocks.find.mockResolvedValue(record);
    await expect(readPublicInvoicePayment(signPublicPaymentToken("request-1"))).rejects.toMatchObject({ status: 410 });
    expect(mocks.qr).not.toHaveBeenCalled();
  });
  it("hides QR if receiving account changed or integration is disabled", async () => {
    const record = request(); record.accountNumber = "OLD-ACCOUNT"; mocks.find.mockResolvedValue(record);
    expect(await readPublicInvoicePayment(signPublicPaymentToken("request-1"))).toMatchObject({ qr: null, qrUnavailable: expect.any(String) });
    expect(mocks.qr).not.toHaveBeenCalled();
  });
  it("serves no-store JSON, with safe errors and no internal fields", async () => {
    const token = signPublicPaymentToken("request-1");
    const context = { params: Promise.resolve({ token }) };
    const response = await GET(new Request("https://test-payments.example.invalid"), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(JSON.stringify(await response.json())).not.toContain("never-expose");
    const invalid = await GET(new Request("https://test-payments.example.invalid"), { params: Promise.resolve({ token: "invalid" }) });
    expect(invalid.status).toBe(404);
    mocks.find.mockRejectedValue(new Error("private database error"));
    const failed = await GET(new Request("https://test-payments.example.invalid"), context);
    expect(failed.status).toBe(503); expect(await failed.text()).not.toContain("private database error");
  });
});

describe("reminder email content", () => {
  it("includes a live link in HTML and text, a test warning, and escapes untrusted content", () => {
    const body = buildInvoiceReminderEmail({ message: '<img src=x onerror="steal()">', customerName: "A & B", period: "<script>", remaining: 5_000_000n, paymentUrl: "https://test-payments.example.invalid/pay/invoices/test-token" });
    expect(body.html).toContain("Xem công nợ và thanh toán");
    expect(body.text).toContain("https://test-payments.example.invalid/pay/invoices/test-token");
    expect(body.html).not.toContain("<img"); expect(body.html).not.toContain("<script>");
    expect(body.html).toContain("A &amp; B");
    expect(body.text).toContain("Không chuyển tiền thật");
    expect(body.html).toContain("tại thời điểm gửi");
  });
});
