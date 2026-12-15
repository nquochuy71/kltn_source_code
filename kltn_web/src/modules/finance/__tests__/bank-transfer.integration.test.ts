import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomInt, randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import type { PaymentRecordInput } from "../service";
import type { SePayTransfer } from "../bank-transfer-schema";

vi.mock("server-only", () => ({}));
const fault = vi.hoisted(() => ({ afterAllocation: false }));
vi.mock("../service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../service")>();
  return { ...actual, recordPaymentInTransaction: async (tx: Prisma.TransactionClient, data: PaymentRecordInput) => {
    const result = await actual.recordPaymentInTransaction(tx, data);
    if (fault.afterAllocation) throw new Error("Injected test failure after allocation and ledger writes");
    return result;
  } };
});
vi.mock("../bank-transfer-config", () => ({
  getSePayTestConfig: () => ({ environment: "TEST", bankName: "MBBank", accountNumber: "TESTONLY123456", holderName: "TEST ONLY", apiKey: "test-only-not-an-external-credential" }),
  buildSePayQrUrl: (_config: unknown, input: { code: string; amount: string }) => `https://vietqr.app/img?des=${input.code}&amount=${input.amount}`,
}));

import { createInvoicePaymentRequest, handleSePayTransfer, reconcileBankTransfer } from "../bank-transfer-service";
import { recordPayment, reversePayment } from "../service";
import { createFinanceTestActor } from "./helpers/invoice-fixture";

describe("SePay TEST transactions on PostgreSQL (synthetic fixtures, no external requests)", () => {
  let actorId: string;
  let customerId: string;
  const invoiceIds: string[] = [];
  const eventIds: string[] = [];
  let sequence = BigInt(Date.now()) * 1_000_000n + BigInt(randomInt(100_000));

  beforeAll(async () => {
    actorId = (await createFinanceTestActor()).id;
    customerId = (await prisma.customer.create({ data: {
      name: `SePay synthetic TEST only ${randomUUID()}`, taxCode: "0310000000", customerType: "DOANH_NGHIEP",
    } })).id;
  });
  afterAll(async () => {
    fault.afterAllocation = false;
    // Exact IDs belong to this run only. Never wipe a table or existing financial data.
    const transfers = eventIds.length ? await prisma.bankTransferTransaction.findMany({
      where: { provider: "SEPAY", environment: "TEST", externalId: { in: eventIds } }, select: { id: true },
    }) : [];
    const requests = invoiceIds.length ? await prisma.financePaymentRequest.findMany({ where: { invoiceId: { in: invoiceIds } }, select: { id: true } }) : [];
    const ledgers = customerId ? await prisma.paymentLedger.findMany({ where: { customerId }, select: { id: true } }) : [];
    const entityIds = [...invoiceIds, ...transfers.map((row) => row.id), ...requests.map((row) => row.id), ...ledgers.map((row) => row.id)];
    if (entityIds.length) await prisma.auditLog.deleteMany({ where: { entityId: { in: entityIds } } });
    if (transfers.length) await prisma.bankTransferTransaction.deleteMany({ where: { id: { in: transfers.map((row) => row.id) } } });
    if (invoiceIds.length) await prisma.financePaymentRequest.deleteMany({ where: { invoiceId: { in: invoiceIds } } });
    if (customerId) {
      await prisma.paymentLedger.deleteMany({ where: { customerId } });
      await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
      await prisma.customer.delete({ where: { id: customerId } });
    }
    if (actorId) {
      await prisma.auditLog.deleteMany({ where: { userId: actorId } });
      await prisma.user.delete({ where: { id: actorId } });
    }
  });

  async function invoiceQr() {
    const invoice = await prisma.invoice.create({ data: {
      customerId, amount: 10_000_000n, issueDate: new Date("2099-01-10T00:00:00Z"), period: "2099-01",
      number: `TEST-QR-${randomUUID()}`, status: "POSTED", sentAt: new Date(), currency: "VND",
    } });
    invoiceIds.push(invoice.id);
    return createInvoicePaymentRequest(invoice.id, actorId);
  }
  function event(code: string, amount = 6_000_000n): SePayTransfer {
    const id = (++sequence).toString();
    eventIds.push(id);
    return { id, gateway: "MBBank", accountNumber: "TESTONLY123456", transferType: "in", transferAmount: amount,
      transactionDate: new Date("2099-01-12T03:00:00Z"), code, content: `Synthetic TEST transfer ${code}`, referenceCode: `TEST-${id}` };
  }

  it("serializes simultaneous delivery of the same event and allocates once", async () => {
    const qr = await invoiceQr();
    const transfer = event(qr.code, 12_000_000n);
    const prepaidBefore = (await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).prepaidBalance;
    const result = await Promise.all([handleSePayTransfer(transfer), handleSePayTransfer(transfer), handleSePayTransfer(transfer)]);
    expect(result.filter((row) => row.duplicate)).toHaveLength(2);
    expect(new Set(result.map((row) => row.id)).size).toBe(1);
    expect(await prisma.paymentLedger.count({ where: { invoiceId: qr.invoiceId } })).toBe(1);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: qr.invoiceId } })).toMatchObject({ paidAmount: 10_000_000n, status: "POSTED" });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).prepaidBalance - prepaidBefore).toBe(2_000_000n);
  });
  it("serializes different payments to the same invoice and preserves final excess", async () => {
    const qr = await invoiceQr();
    const prepaidBefore = (await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).prepaidBalance;
    await Promise.all([handleSePayTransfer(event(qr.code, 6_000_000n)), handleSePayTransfer(event(qr.code, 5_000_000n))]);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: qr.invoiceId } })).toMatchObject({ paidAmount: 10_000_000n, status: "POSTED" });
    expect(await prisma.paymentLedger.count({ where: { invoiceId: qr.invoiceId } })).toBe(2);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).prepaidBalance - prepaidBefore).toBe(1_000_000n);
  });
  it("rolls back the claim, invoice, prepaid increment, ledger and audit after a downstream error", async () => {
    const qr = await invoiceQr();
    const transfer = event(qr.code, 12_000_000n);
    const prepaidBefore = (await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).prepaidBalance;
    fault.afterAllocation = true;
    try { await expect(handleSePayTransfer(transfer)).rejects.toThrow("Injected test failure"); }
    finally { fault.afterAllocation = false; }
    expect(await prisma.bankTransferTransaction.count({ where: { externalId: transfer.id, environment: "TEST" } })).toBe(0);
    expect(await prisma.paymentLedger.count({ where: { invoiceId: qr.invoiceId } })).toBe(0);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: qr.invoiceId } })).toMatchObject({ paidAmount: 0n, status: "POSTED" });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).prepaidBalance).toBe(prepaidBefore);
    expect((await handleSePayTransfer(transfer)).duplicate).toBe(false);
    expect(await prisma.paymentLedger.count({ where: { invoiceId: qr.invoiceId } })).toBe(1);
  });
  it("does not allocate a replay again after its receipt has been reversed", async () => {
    const qr = await invoiceQr();
    const transfer = event(qr.code);
    const accepted = await handleSePayTransfer(transfer);
    const stored = await prisma.bankTransferTransaction.findUniqueOrThrow({ where: { id: accepted.id } });
    await reversePayment(stored.paymentLedgerId!, "Synthetic fixture reversal only", actorId);
    expect((await handleSePayTransfer(transfer)).duplicate).toBe(true);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: qr.invoiceId } })).toMatchObject({ paidAmount: 0n, status: "POSTED" });
    expect(await prisma.paymentLedger.count({ where: { invoiceId: qr.invoiceId } })).toBe(2);
  });
  it("holds possible manually-recorded duplicates and supports concurrent explicit reconciliation once", async () => {
    const qr = await invoiceQr();
    await recordPayment({ customerId, invoiceId: qr.invoiceId, amount: 1_000_000, paidDate: new Date("2099-01-12"), period: "2099-01", kind: "PAYMENT", recordedById: actorId });
    const pending = await handleSePayTransfer(event(qr.code));
    expect(pending.status).toBe("PENDING_MATCH");
    expect(await prisma.paymentLedger.count({ where: { invoiceId: qr.invoiceId } })).toBe(1);
    const input = { transferId: pending.id, invoiceId: qr.invoiceId, note: "Synthetic review: separate transfer verified" };
    const attempts = await Promise.allSettled([reconcileBankTransfer(input, actorId), reconcileBankTransfer(input, actorId)]);
    expect(attempts.filter((row) => row.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((row) => row.status === "rejected")).toHaveLength(1);
    expect(await prisma.paymentLedger.count({ where: { invoiceId: qr.invoiceId } })).toBe(2);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: qr.invoiceId } })).toMatchObject({ paidAmount: 7_000_000n, status: "POSTED" });
  });
});
