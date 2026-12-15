import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createFinanceTestActor, confirmTestInvoice } from "./helpers/invoice-fixture";
import { prisma } from "@/lib/db";
import { CustomerType, PaymentLedgerKind } from "@prisma/client";

vi.mock("server-only", () => ({}));

import {
  createInvoice,
  recordPayment,
  reversePayment,
  getInvoices,
  getPaymentLedgers,
} from "../service";

describe("Finance Customer Type Integration Tests", () => {
  const createdCustomerIds: string[] = [];
  const createdInvoiceIds: string[] = [];
  const createdPaymentIds: string[] = [];
  let actorId: string;
  beforeAll(async () => { actorId = (await createFinanceTestActor()).id; });

  afterAll(async () => {
    // Cleanup created records
    await prisma.paymentLedger.deleteMany({ where: { id: { in: createdPaymentIds } } });
    await prisma.vatDemoInvoice.deleteMany({ where: { invoiceId: { in: createdInvoiceIds } } });
    await prisma.invoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
    await prisma.customer.deleteMany({ where: { id: { in: createdCustomerIds } } });
    if (actorId) {
      await prisma.auditLog.deleteMany({ where: { userId: actorId } });
      await prisma.user.delete({ where: { id: actorId } });
    }
  });

  async function createTestCustomer(type: CustomerType, name = "Finance Test Cust") {
    const cust = await prisma.customer.create({
      data: {
        customerType: type,
        name,
        fileCode: `FC${Math.floor(1000 + Math.random() * 9000)}`,
        taxCode: "0101010101",
        serviceStatus: "LEAD",
      },
    });
    createdCustomerIds.push(cust.id);
    return cust;
  }

  it("should snapshot customerType on createInvoice and recordPayment, and preserve history after customer changes type", async () => {
    // 1. Create a customer with DOANH_NGHIEP type
    const customer = await createTestCustomer(CustomerType.DOANH_NGHIEP, "Company Alfa");

    // 2. Create manual invoice
    const invoice = await createInvoice({
      customerId: customer.id,
      amount: 1500000,
      issueDate: new Date(),
      period: "2026-08",
      note: "Invoice for Company Alfa",
    });
    expect(invoice.id).toBeDefined();
    createdInvoiceIds.push(invoice.id);

    // Verify invoice's customerType is DOANH_NGHIEP
    const savedInvoice = await prisma.invoice.findUnique({ where: { id: invoice.id } });
    expect(savedInvoice?.customerType).toBe(CustomerType.DOANH_NGHIEP);

    // 3. Record payment ledger entry
    await confirmTestInvoice(invoice.id, actorId);
    const payment = await recordPayment({
      customerId: customer.id,
      invoiceId: invoice.id,
      amount: 1500000,
      paidDate: new Date(),
      period: "2026-08",
      kind: PaymentLedgerKind.PAYMENT,
      note: "Full payment Alpha",
    });
    expect(payment.id).toBeDefined();
    createdPaymentIds.push(payment.id);

    // Verify payment's customerType is DOANH_NGHIEP
    const savedPayment = await prisma.paymentLedger.findUnique({ where: { id: payment.id } });
    expect(savedPayment?.customerType).toBe(CustomerType.DOANH_NGHIEP);

    const paymentByCustomer = await getPaymentLedgers({ search: "Company Alfa", limit: 100 });
    expect(paymentByCustomer.items.some((item) => item.id === payment.id)).toBe(true);

    const paymentByDisplayedCode = await getPaymentLedgers({ search: payment.id.slice(-8), limit: 100 });
    expect(paymentByDisplayedCode.items.some((item) => item.id === payment.id)).toBe(true);

    // 4. Force alter customerType in CRM/Customer table (simulating CRM change, bypass ACTIVE contract constraint since no active contract exists)
    await prisma.customer.update({
      where: { id: customer.id },
      data: { customerType: CustomerType.HO_KINH_DOANH },
    });

    // 5. Verify the historical invoice and payment records' customerType did NOT change!
    const histInvoice = await prisma.invoice.findUnique({ where: { id: invoice.id } });
    expect(histInvoice?.customerType).toBe(CustomerType.DOANH_NGHIEP); // Stays DOANH_NGHIEP

    const histPayment = await prisma.paymentLedger.findUnique({ where: { id: payment.id } });
    expect(histPayment?.customerType).toBe(CustomerType.DOANH_NGHIEP); // Stays DOANH_NGHIEP
  });

  it("should copy customerType from original payment ledger entry in reversePayment", async () => {
    const customer = await createTestCustomer(CustomerType.HO_KINH_DOANH, "HKD Binh Minh");

    const invoice = await createInvoice({
      customerId: customer.id,
      amount: 2000000,
      issueDate: new Date(),
      period: "2026-08",
    });
    createdInvoiceIds.push(invoice.id);

    await confirmTestInvoice(invoice.id, actorId);
    const payment = await recordPayment({
      customerId: customer.id,
      invoiceId: invoice.id,
      amount: 2000000,
      paidDate: new Date(),
      period: "2026-08",
      kind: PaymentLedgerKind.PAYMENT,
    });
    createdPaymentIds.push(payment.id);

    // Perform Reversal / Reversal transaction
    const reversal = await reversePayment(payment.id, "Correcting transaction error");
    expect(reversal.id).toBeDefined();
    createdPaymentIds.push(reversal.id);

    // Reversal customerType should copy original payment's customerType (HO_KINH_DOANH)
    const savedReversal = await prisma.paymentLedger.findUnique({ where: { id: reversal.id } });
    expect(savedReversal?.customerType).toBe(CustomerType.HO_KINH_DOANH);
    expect(savedReversal?.amount).toBe(-2000000n);
  });

  it("should correctly support listing and filtering by customerType", async () => {
    const customerDN = await createTestCustomer(CustomerType.DOANH_NGHIEP, "Company Beta");
    const customerHKD = await createTestCustomer(CustomerType.HO_KINH_DOANH, "HKD Tre Xanh");

    const invDN = await createInvoice({
      customerId: customerDN.id,
      amount: 1000000,
      issueDate: new Date(),
      period: "2026-08",
    });
    createdInvoiceIds.push(invDN.id);

    const invHKD = await createInvoice({
      customerId: customerHKD.id,
      amount: 1000000,
      issueDate: new Date(),
      period: "2026-08",
    });
    createdInvoiceIds.push(invHKD.id);

    // 1. Filter invoices by DOANH_NGHIEP
    const resDN = await getInvoices({ customerType: CustomerType.DOANH_NGHIEP, limit: 100 });
    const hasInvDN = resDN.items.some((item) => item.id === invDN.id);
    const hasInvHKD = resDN.items.some((item) => item.id === invHKD.id);
    expect(hasInvDN).toBe(true);
    expect(hasInvHKD).toBe(false);

    // 2. Filter invoices by HO_KINH_DOANH
    const resHKD = await getInvoices({ customerType: CustomerType.HO_KINH_DOANH, limit: 100 });
    const hasInvDN_2 = resHKD.items.some((item) => item.id === invDN.id);
    const hasInvHKD_2 = resHKD.items.some((item) => item.id === invHKD.id);
    expect(hasInvDN_2).toBe(false);
    expect(hasInvHKD_2).toBe(true);

    // 3. Filter by REVIEW (null customerType in DB)
    // Create an invoice with null customerType directly to test fallback/review filtering
    const invNull = await prisma.invoice.create({
      data: {
        customerId: customerDN.id,
        amount: 500000n,
        issueDate: new Date(),
        customerType: null,
      },
    });
    createdInvoiceIds.push(invNull.id);

    const resReview = await getInvoices({ customerType: "REVIEW", limit: 100 });
    const hasInvNull = resReview.items.some((item) => item.id === invNull.id);
    const hasInvDN_3 = resReview.items.some((item) => item.id === invDN.id);
    expect(hasInvNull).toBe(true);
    expect(hasInvDN_3).toBe(false);
  });
});
