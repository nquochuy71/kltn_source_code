import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createFinanceTestActor, confirmTestInvoice } from "./helpers/invoice-fixture";
import { prisma } from "@/lib/db";
import { InvoiceStatus, PaymentLedgerKind, Customer } from "@prisma/client";
import { invoicePaymentStatus, isInvoiceOverdue } from "../invoice-status";
import {
  createInvoice,
  recordPayment,
  reversePayment,
  scanAndSendDunningEscalations,
} from "../service";

describe("Finance Module Unit Tests", () => {
  let testCustomer: Customer;
  let actorId: string;

  beforeAll(async () => {
    actorId = (await createFinanceTestActor()).id;
    // Create a temporary customer for testing
    testCustomer = await prisma.customer.create({
      data: {
        name: "Test Customer Finance Ltd",
        taxCode: "1234567899",
        prepaidBalance: 0n,
      },
    });
  });

  afterAll(async () => {
    // Clean up all invoices, payments, and customers created during the tests
    if (testCustomer) {
      await prisma.paymentLedger.deleteMany({
        where: { customerId: testCustomer.id },
      });
      await prisma.vatDemoInvoice.deleteMany({ where: { invoice: { customerId: testCustomer.id } } });
      await prisma.invoice.deleteMany({
        where: { customerId: testCustomer.id },
      });
      await prisma.customer.delete({
        where: { id: testCustomer.id },
      });
    }
    if (actorId) {
      await prisma.auditLog.deleteMany({ where: { userId: actorId } });
      await prisma.user.delete({ where: { id: actorId } });
    }
  });

  it("should create a manual invoice successfully", async () => {
    const invoice = await createInvoice({
      customerId: testCustomer.id,
      amount: 1000000,
      issueDate: new Date(),
      dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      period: "2026-07",
      note: "Test manual invoice",
    });

    expect(invoice).toBeDefined();
    expect(invoice.amount).toBe(1000000);
    expect(invoice.paidAmount).toBe(0);
    expect(invoice.status).toBe(InvoiceStatus.DRAFT);
    expect(invoice.period).toBe("2026-07");
  });

  it("should record payment and update invoice paidAmount and status", async () => {
    // 1. Create an invoice
    const invoice = await createInvoice({
      customerId: testCustomer.id,
      amount: 2000000,
      issueDate: new Date(),
      dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      period: "2026-07",
      note: "Test record payment invoice",
    });

    // 2. Record partial payment
    await confirmTestInvoice(invoice.id, actorId);
    const payment1 = await recordPayment({
      customerId: testCustomer.id,
      invoiceId: invoice.id,
      amount: 1200000,
      paidDate: new Date(),
      period: "2026-07",
      kind: PaymentLedgerKind.PAYMENT,
      note: "Partial payment",
    });

    expect(payment1).toBeDefined();
    expect(payment1.amount).toBe(1200000);

    // Payment changes, while the receivable remains posted.
    const updatedInvoice1 = await prisma.invoice.findUnique({
      where: { id: invoice.id },
    });
    expect(updatedInvoice1?.paidAmount).toBe(1200000n);
    expect(updatedInvoice1?.status).toBe(InvoiceStatus.POSTED);
    expect(invoicePaymentStatus(updatedInvoice1!)).toBe("PARTIAL");

    // 3. Record remaining payment
    const payment2 = await recordPayment({
      customerId: testCustomer.id,
      invoiceId: invoice.id,
      amount: 800000,
      paidDate: new Date(),
      period: "2026-07",
      kind: PaymentLedgerKind.PAYMENT,
      note: "Remaining payment",
    });

    expect(payment2).toBeDefined();
    expect(payment2.amount).toBe(800000);

    // Full payment is derived from amounts, independently of posting.
    const updatedInvoice2 = await prisma.invoice.findUnique({
      where: { id: invoice.id },
    });
    expect(updatedInvoice2?.paidAmount).toBe(2000000n);
    expect(updatedInvoice2?.status).toBe(InvoiceStatus.POSTED);
    expect(invoicePaymentStatus(updatedInvoice2!)).toBe("PAID");
  });

  it("should add excess payments to customer prepaid balance", async () => {
    // 1. Create an invoice
    const invoice = await createInvoice({
      customerId: testCustomer.id,
      amount: 1500000,
      issueDate: new Date(),
      dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      period: "2026-07",
      note: "Test excess payment",
    });

    // 2. Record payment of 2000000 (excess of 500000)
    await confirmTestInvoice(invoice.id, actorId);
    await recordPayment({
      customerId: testCustomer.id,
      invoiceId: invoice.id,
      amount: 2000000,
      paidDate: new Date(),
      period: "2026-07",
      kind: PaymentLedgerKind.PAYMENT,
      note: "Excess payment recording",
    });

    // Verify customer prepaidBalance is incremented by 500000
    const customer = await prisma.customer.findUnique({
      where: { id: testCustomer.id },
    });
    expect(customer?.prepaidBalance).toBe(500000n);
  });

  it("should support reversal payment (bút toán đảo) to revert payment and restore invoice state", async () => {
    // 1. Reset customer prepaid balance for clean test
    await prisma.customer.update({
      where: { id: testCustomer.id },
      data: { prepaidBalance: 0n },
    });

    // 2. Create an invoice
    const invoice = await createInvoice({
      customerId: testCustomer.id,
      amount: 3000000,
      issueDate: new Date(),
      dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      period: "2026-07",
      note: "Test reversal invoice",
    });

    // 3. Record payment
    await confirmTestInvoice(invoice.id, actorId);
    const payment = await recordPayment({
      customerId: testCustomer.id,
      invoiceId: invoice.id,
      amount: 3000000,
      paidDate: new Date(),
      period: "2026-07",
      kind: PaymentLedgerKind.PAYMENT,
      note: "Payment to be reversed",
    });

    // 4. Reverse the payment
    const reversal = await reversePayment(payment.id, "Testing payment correction");

    expect(reversal).toBeDefined();
    expect(reversal.amount).toBe(-3000000);
    expect(reversal.kind).toBe(PaymentLedgerKind.REVERSAL);

    // Verify original payment has reversedById set
    const origUpdated = await prisma.paymentLedger.findUnique({
      where: { id: payment.id },
    });
    expect(origUpdated?.reversedById).toBe(reversal.id);

    // Reversal reopens the balance and preserves the posted document.
    const revertedInvoice = await prisma.invoice.findUnique({
      where: { id: invoice.id },
    });
    expect(revertedInvoice?.paidAmount).toBe(0n);
    expect(revertedInvoice?.status).toBe(InvoiceStatus.POSTED);
    expect(invoicePaymentStatus(revertedInvoice!)).toBe("UNPAID");
  });

  it("should detect overdue invoices in dunning scan and trigger alerts", async () => {
    // 1. Create a past due invoice
    const pastDate = new Date();
    pastDate.setDate(pastDate.getDate() - 10); // 10 days ago

    const overdueInvoice = await createInvoice({
      customerId: testCustomer.id,
      amount: 5000000,
      issueDate: pastDate,
      dueDate: pastDate, // already overdue
      period: "2026-07",
      note: "Test overdue invoice dunning",
    });

    // 2. Run scan
    await confirmTestInvoice(overdueInvoice.id, actorId);
    const scoped = await prisma.invoice.findMany({ where: { id: overdueInvoice.id }, include: { customer: { select: { id: true, name: true, assigneeId: true, managerId: true } } } });
    const find = vi.spyOn(prisma.invoice, "findMany").mockResolvedValueOnce(scoped);
    const scanResult = await scanAndSendDunningEscalations();
    find.mockRestore();
    expect(scanResult.success).toBe(true);

    // Scanning reads overdue debt without rewriting the document state.
    const checkedInvoice = await prisma.invoice.findUnique({
      where: { id: overdueInvoice.id },
    });
    expect(checkedInvoice?.status).toBe(InvoiceStatus.POSTED);
    expect(isInvoiceOverdue(checkedInvoice!)).toBe(true);
  });
});
