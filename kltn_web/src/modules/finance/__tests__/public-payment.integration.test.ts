import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { createFinanceTestActor } from "./helpers/invoice-fixture";
vi.mock("server-only", () => ({}));
vi.mock("../bank-transfer-config", () => ({
  getSePayTestConfig: () => ({ environment: "TEST", bankName: "MBBank", accountNumber: "TESTPUBLIC123456", holderName: "TEST ONLY", apiKey: "synthetic-test-key-not-external" }),
  buildSePayQrUrl: (_config: unknown, input: { amount: string; code: string }) => `https://vietqr.app/img?amount=${input.amount}&des=${input.code}`,
}));
import { createInvoicePaymentRequest, handleSePayTransfer } from "../bank-transfer-service";
import { signPublicPaymentToken } from "../public-payment-token";
import { readPublicInvoicePayment } from "../public-payment-service";

describe("public payment link and channel on PostgreSQL (isolated synthetic fixtures)", () => {
  let customerId: string;
  let actorId: string;
  let invoiceId: string;
  const eventIds: string[] = [];
  beforeAll(async () => {
    vi.stubEnv("FINANCE_PAYMENT_LINK_SECRET", "synthetic-public-payment-integration-key-at-least-32");
    vi.stubEnv("FINANCE_PAYMENT_LINK_TTL_DAYS", "30");
    actorId = (await createFinanceTestActor()).id;
    customerId = (await prisma.customer.create({ data: { name: `Public payment synthetic test ${randomUUID()}`, taxCode: "0310000000", customerType: "DOANH_NGHIEP" } })).id;
    invoiceId = (await prisma.invoice.create({ data: {
      customerId, number: `PUBLIC-TEST-${randomUUID()}`, amount: 7_000_000n, issueDate: new Date("2099-01-01"), dueDate: new Date("2099-01-15"),
      period: "2099-01", status: "POSTED", sentAt: new Date(), currency: "VND",
    } })).id;
  });
  afterAll(async () => {
    // Delete only the rows created by this test; no external SePay request or email is sent.
    if (invoiceId) {
      const requests = await prisma.financePaymentRequest.findMany({ where: { invoiceId }, select: { id: true } });
      const receipts = await prisma.paymentLedger.findMany({ where: { invoiceId }, select: { id: true } });
      const transfers = eventIds.length ? await prisma.bankTransferTransaction.findMany({ where: { provider: "SEPAY", environment: "TEST", externalId: { in: eventIds } }, select: { id: true } }) : [];
      const ids = [invoiceId, ...requests.map((row) => row.id), ...receipts.map((row) => row.id), ...transfers.map((row) => row.id)];
      await prisma.auditLog.deleteMany({ where: { entityId: { in: ids } } });
      if (transfers.length) await prisma.bankTransferTransaction.deleteMany({ where: { id: { in: transfers.map((row) => row.id) } } });
      await prisma.financePaymentRequest.deleteMany({ where: { invoiceId } });
      await prisma.paymentLedger.deleteMany({ where: { invoiceId } });
      await prisma.invoice.delete({ where: { id: invoiceId } });
    }
    if (customerId) await prisma.customer.delete({ where: { id: customerId } });
    if (actorId) { await prisma.auditLog.deleteMany({ where: { userId: actorId } }); await prisma.user.delete({ where: { id: actorId } }); }
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });
  it("keeps the same link while debt goes 7m -> 5m -> 0, persists BANK_TRANSFER, and never writes on GET", async () => {
    const qr = await createInvoicePaymentRequest(invoiceId, actorId);
    const token = signPublicPaymentToken(qr.id);
    const httpOrigin = process.env.FINANCE_PAYMENT_HTTP_TEST_ORIGIN;
    async function checkHttp(remaining: string, state: "READY" | "PAID") {
      if (!httpOrigin) return;
      expect(new URL(httpOrigin).hostname).toBe("127.0.0.1");
      const response = await fetch(`${httpOrigin}/api/public/invoice-payments/${token}`, { redirect: "manual" });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      const body = await response.json();
      expect(body.data).toMatchObject({ remaining, state });
      if (state === "PAID") expect(body.data.qr).toBeNull();
      else expect(new URL(body.data.qr.url).searchParams.get("amount")).toBe(remaining);
      const page = await fetch(`${httpOrigin}/pay/invoices/${token}`, { redirect: "manual" });
      expect(page.status).toBe(200);
      expect(page.headers.get("referrer-policy")).toBe("no-referrer");
      const html = await page.text();
      expect(html).toContain("Công nợ và thanh toán");
      expect(html).toContain(state === "PAID" ? "Đã thanh toán" : "QR TEST");
      const internal = await fetch(`${httpOrigin}/finance`, { redirect: "manual" });
      expect(internal.status).toBe(307);
      expect(new URL(internal.headers.get("location")!, httpOrigin).pathname).toBe("/login");
    }
    const counts = async () => Promise.all([prisma.paymentLedger.count({ where: { invoiceId } }), prisma.financePaymentRequest.count({ where: { invoiceId } })]);
    const before = await counts();
    expect((await readPublicInvoicePayment(token)).remaining).toBe("7000000");
    await checkHttp("7000000", "READY");
    expect(await counts()).toEqual(before);
    for (const [index, amount] of [2_000_000n, 5_000_000n].entries()) {
      const id = `${BigInt(Date.now()) * 10000n + BigInt(index)}`; eventIds.push(id);
      await handleSePayTransfer({ id, gateway: "MBBank", accountNumber: "TESTPUBLIC123456", transactionDate: new Date(), transferType: "in", transferAmount: amount, code: qr.code, content: qr.code, referenceCode: `PUBLIC-TEST-${randomUUID()}` });
      const response = await readPublicInvoicePayment(token);
      if (index === 0) { expect(response.remaining).toBe("5000000"); expect(response.qr?.url).toContain("amount=5000000"); }
      else expect(response).toMatchObject({ state: "PAID", remaining: "0", qr: null });
      await checkHttp(index === 0 ? "5000000" : "0", index === 0 ? "READY" : "PAID");
    }
    const entries = await prisma.paymentLedger.findMany({ where: { invoiceId } });
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.paymentChannel === "BANK_TRANSFER")).toBe(true);
    const after = await counts();
    await readPublicInvoicePayment(token);
    expect(await counts()).toEqual(after);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).prepaidBalance).toBe(0n);
  });
});
