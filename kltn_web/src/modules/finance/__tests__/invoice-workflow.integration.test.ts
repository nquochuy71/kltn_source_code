import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
vi.mock("server-only", () => ({}));
import { createInvoice, getInvoices, recordPayment, reversePayment } from "../service";
import { saveInvoiceDocument, resetInvoiceToDraft } from "../invoice-workflow-service";
import { getFinanceMonthSummary } from "../report-service";
import { createFinanceTestActor } from "./helpers/invoice-fixture";
import { randomUUID } from "node:crypto";
import { saveWorkspaceDraft } from "../invoice-draft-service";
import { invoiceDocumentFields } from "../invoice-field-errors";

describe("invoice lifecycle on PostgreSQL (test fixtures only)", () => {
  let actorId: string;
  let customerId: string;
  let otherCustomerId: string;
  const invoices: string[] = [];
  const period = "2099-01";
  beforeAll(async () => {
    actorId = (await createFinanceTestActor()).id;
    customerId = (await prisma.customer.create({ data: { name: "Invoice lifecycle test only", taxCode: "0310000000", customerType: "DOANH_NGHIEP" } })).id;
    otherCustomerId = (await prisma.customer.create({ data: { name: "Reassigned invoice test only", taxCode: "0320000000", customerType: "HO_KINH_DOANH" } })).id;
  });
  afterAll(async () => {
    if (customerId) {
      await prisma.paymentLedger.deleteMany({ where: { customerId: { in: [customerId, otherCustomerId].filter(Boolean) } } });
      await prisma.vatDemoInvoice.deleteMany({ where: { invoiceId: { in: invoices } } });
      await prisma.invoice.deleteMany({ where: { id: { in: invoices } } });
      await prisma.customer.delete({ where: { id: customerId } });
    }
    if (otherCustomerId) await prisma.customer.delete({ where: { id: otherCustomerId } });
    if (actorId) {
      await prisma.auditLog.deleteMany({ where: { userId: actorId } });
      await prisma.user.delete({ where: { id: actorId } });
    }
  });
  async function draft() {
    const invoice = await createInvoice({ customerId, amount: 5_500_000, vatPercent: 10, issueDate: new Date("2099-01-10"), dueDate: new Date("2099-01-25"), period, actorUserId: actorId });
    invoices.push(invoice.id);
    return invoice.id;
  }
  function input(invoiceId: string) {
    return { invoiceId, sellerName: "Đơn vị minh họa", sellerTaxCode: "0300000000", sellerAddress: "Địa chỉ minh họa", buyerAddress: "Địa chỉ minh họa", description: "Dịch vụ minh họa", paymentMethod: "CK" as const, issueDate: "2099-01-10", dueDate: "2099-01-25", period, amount: "5500000", vatPercent: 10 };
  }
  it("filters overdue and payment before pagination, matches totals and reacts to payment reversals", async () => {
    const period = "2020-01";
    const rows = await Promise.all([
      { status: "POSTED" as const, paidAmount: 0n, dueDate: new Date("2020-01-10") },
      { status: "POSTED" as const, paidAmount: 40n, dueDate: new Date("2020-01-10") },
      { status: "POSTED" as const, paidAmount: 100n, dueDate: new Date("2020-01-10") },
      { status: "DRAFT" as const, paidAmount: 0n, dueDate: new Date("2020-01-10") },
      { status: "POSTED" as const, paidAmount: 0n, dueDate: null },
    ].map((data) => prisma.invoice.create({ data: { ...data, customerId, period, amount: 100n } })));
    invoices.push(...rows.map((row) => row.id));
    const overdue = await getInvoices({ customerId, period, overdue: true, limit: 1 });
    expect(overdue.pagination.total).toBe(2);
    expect(overdue.items).toHaveLength(1);
    expect(overdue.items[0].isOverdue).toBe(true);
    const allOverdue = await getInvoices({ customerId, period, overdue: true, limit: 100 });
    const summary = await getFinanceMonthSummary(period);
    expect(allOverdue.items.reduce((sum, row) => sum + row.amount - row.paidAmount, 0)).toBe(Number(summary.overdue.total));
    expect((await getInvoices({ customerId, period, overdue: false })).pagination.total).toBe(3);
    expect((await getInvoices({ customerId, period, paymentStatus: "PARTIAL", overdue: true })).items.map((row) => row.id)).toEqual([rows[1].id]);
    expect((await getInvoices({ customerId, period, paymentStatus: "PAID", overdue: true })).pagination.total).toBe(0);
    expect((await getInvoices({ customerId, period, paymentStatus: "UNPAID" })).pagination.total).toBe(2);
    expect((await getInvoices({ customerId, period, status: "DRAFT", overdue: true })).pagination.total).toBe(0);
    const receipt = await recordPayment({ customerId, invoiceId: rows[0].id, amount: 100, paidDate: new Date(), period, kind: "PAYMENT", recordedById: actorId });
    expect((await getInvoices({ customerId, period, overdue: true })).pagination.total).toBe(1);
    await reversePayment(receipt.id, "Test payment reversal", actorId);
    expect((await getInvoices({ customerId, period, overdue: true })).pagination.total).toBe(2);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: rows[0].id } })).status).toBe("POSTED");
  });
  it("drafts have no debt; confirmation posts once; payment reduces debt without rewriting the document", async () => {
    const baseline = await getFinanceMonthSummary(period);
    const id = await draft();
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total);
    await saveInvoiceDocument(input(id), actorId, false);
    const before = await prisma.invoice.findUniqueOrThrow({ where: { id } });
    expect(before.status).toBe("DRAFT");
    const silence = vi.spyOn(console, "error").mockImplementation(() => {});
    try { await expect(recordPayment({ customerId, invoiceId: id, amount: 1, paidDate: new Date("2099-01-12"), period, kind: "PAYMENT" })).rejects.toThrow("chưa được xác nhận"); } finally { silence.mockRestore(); }
    const [first, second] = await Promise.all([saveInvoiceDocument(input(id), actorId, true), saveInvoiceDocument(input(id), actorId, true)]);
    expect(first.id).toBe(second.id);
    expect([first, second].filter((value) => value.alreadyConfirmed)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "finance.invoice.confirm" } })).toBe(1);
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total + 5_500_000n);
    const document = await prisma.vatDemoInvoice.findUniqueOrThrow({ where: { invoiceId: id } });
    expect(document.snapshot).toEqual(expect.objectContaining({ net: "5000000", vat: "500000", gross: "5500000" }));
    await recordPayment({ customerId, invoiceId: id, amount: 2_000_000, paidDate: new Date("2099-01-12"), period, kind: "PAYMENT", recordedById: actorId });
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id } })).paidAmount).toBe(2_000_000n);
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total + 3_500_000n);
    await saveInvoiceDocument({ ...input(id), amount: "1" }, actorId, true);
    expect((await prisma.vatDemoInvoice.findUniqueOrThrow({ where: { invoiceId: id } })).snapshot).toEqual(document.snapshot);
    await Promise.all([1, 2].map(() => recordPayment({ customerId, invoiceId: id, amount: 500_000, paidDate: new Date("2099-01-13"), period, kind: "PAYMENT", recordedById: actorId })));
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id } })).paidAmount).toBe(3_000_000n);
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total + 2_500_000n);
  });
  it("allocates different sequential numbers when different drafts are confirmed concurrently", async () => {
    const ids = await Promise.all([draft(), draft()]);
    const result = await Promise.all(ids.map((id) => saveInvoiceDocument(input(id), actorId, true)));
    expect(new Set(result.map((row) => row.number)).size).toBe(2);
    const numbers = result.map((row) => Number(row.number.slice(-6))).sort((a, b) => a - b);
    expect(numbers[1] - numbers[0]).toBe(1);
    expect(result.every((row) => /^INV-2099-\d{6}$/.test(row.number))).toBe(true);
  });
  it("retries one incomplete workspace draft, then confirms it without duplicating debt", async () => {
    const invoiceId = randomUUID();
    invoices.push(invoiceId);
    const baseline = await getFinanceMonthSummary(period);
    const draftInput = { ...input(invoiceId), customerId, sellerTaxCode: "", sellerPhone: "", sellerBankAccount: "", referenceCode: "Test only", note: "Incomplete test draft" };
    const [first, second] = await Promise.all([saveWorkspaceDraft(draftInput, actorId), saveWorkspaceDraft(draftInput, actorId)]);
    expect(first.invoiceId).toBe(second.invoiceId);
    expect(first.documentId).toBe(second.documentId);
    expect(await prisma.invoice.count({ where: { id: invoiceId } })).toBe(1);
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total);
    const confirmed = await saveInvoiceDocument({ ...input(invoiceId), sellerTaxCode: "", sellerName: "", sellerAddress: "" }, actorId, true);
    expect(confirmed.status).toBe("POSTED");
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total + 5_500_000n);
    expect((await prisma.vatDemoInvoice.findUniqueOrThrow({ where: { invoiceId } })).snapshot).toMatchObject({ mode: "DATA", gross: "5500000", seller: { taxCode: "" } });
    expect(await prisma.misaInvoiceIssue.count({ where: { invoiceId } })).toBe(0);
    await expect(saveWorkspaceDraft(draftInput, actorId)).rejects.toThrow("Chỉ có thể sửa");
  });
  it("posts the VAT-exclusive entered price as an inclusive receivable without rewriting its creator", async () => {
    const invoiceId = randomUUID(); invoices.push(invoiceId);
    const baseline = await getFinanceMonthSummary(period);
    const fields = { ...input(invoiceId), customerId, netAmount: "5000000", amount: "5400000", vatPercent: 8, sellerPhone: "", sellerBankAccount: "", referenceCode: "", note: "" };
    await saveWorkspaceDraft(fields, actorId);
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total);
    await saveInvoiceDocument(invoiceDocumentFields(fields), actorId, true);
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total + 5_400_000n);
    expect(await prisma.vatDemoInvoice.findUniqueOrThrow({ where: { invoiceId } })).toMatchObject({ createdById: actorId, snapshot: { net: "5000000", vat: "400000", gross: "5400000" } });
    expect(await prisma.auditLog.count({ where: { entityId: invoiceId, userId: actorId, action: "finance.invoice.createDraft" } })).toBe(1);
  });
  it("resets posting once, reserves its number, and re-confirms edited debt without duplication", async () => {
    const id = await draft();
    const baseline = await getFinanceMonthSummary(period);
    const posted = await saveInvoiceDocument(input(id), actorId, true);
    const resets = await Promise.all([resetInvoiceToDraft({ invoiceId: id }, actorId), resetInvoiceToDraft({ invoiceId: id }, actorId)]);
    expect(resets.filter((row) => row.alreadyDraft)).toHaveLength(1);
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "DRAFT", number: posted.number, paidAmount: 0n, sentAt: null, sentById: null });
    expect(await prisma.vatDemoInvoice.findUniqueOrThrow({ where: { invoiceId: id } })).toMatchObject({ createdById: actorId, snapshot: { kind: "DRAFT_FORM", fields: { netAmount: "5000000" } } });
    const nextId = await draft(); const next = await saveInvoiceDocument(input(nextId), actorId, true);
    expect(Number(next.number.slice(-6))).toBe(Number(posted.number.slice(-6)) + 1);
    const edited = { ...input(id), customerId, netAmount: "6000000", amount: "6600000", sellerPhone: "", sellerBankAccount: "", referenceCode: "", note: "Edited test only" };
    await saveWorkspaceDraft(edited, actorId);
    expect((await saveInvoiceDocument(invoiceDocumentFields(edited), actorId, true)).number).toBe(posted.number);
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total + 5_500_000n + 6_600_000n);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "finance.invoice.resetToDraft" } })).toBe(1);
  });
  it("blocks reset until receipts are reversed, keeping the original and reversal ledgers", async () => {
    const id = await draft(); await saveInvoiceDocument(input(id), actorId, true);
    const receipt = await recordPayment({ customerId, invoiceId: id, amount: 500_000, paidDate: new Date("2099-01-12"), period, kind: "PAYMENT", recordedById: actorId });
    await expect(resetInvoiceToDraft({ invoiceId: id }, actorId)).rejects.toThrow("thanh toán");
    await reversePayment(receipt.id, "Test fixture reversal", actorId);
    await resetInvoiceToDraft({ invoiceId: id }, actorId);
    expect(await prisma.paymentLedger.count({ where: { invoiceId: id } })).toBe(2);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "DRAFT", paidAmount: 0n });
  });
  it("serializes a receipt racing with reset so a draft cannot acquire payment", async () => {
    const id = await draft(); await saveInvoiceDocument(input(id), actorId, true);
    const silence = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const results = await Promise.allSettled([
        resetInvoiceToDraft({ invoiceId: id }, actorId),
        recordPayment({ customerId, invoiceId: id, amount: 500_000, paidDate: new Date("2099-01-12"), period, kind: "PAYMENT", recordedById: actorId }),
      ]);
      expect(results.filter((row) => row.status === "fulfilled")).toHaveLength(1);
      const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id } });
      expect(invoice.status === "DRAFT" ? invoice.paidAmount === 0n : invoice.status === "POSTED" && invoice.paidAmount === 500_000n).toBe(true);
    } finally { silence.mockRestore(); }
  });
  it("reassigns saved and reset drafts, then posts and collects from the new customer only", async () => {
    const id = await draft(); const baseline = await getFinanceMonthSummary(period);
    await prisma.invoice.update({ where: { id }, data: { generationKey: `test-only-${id}` } });
    const fields = { ...input(id), customerId: otherCustomerId, netAmount: "5000000", sellerPhone: "", sellerBankAccount: "", referenceCode: "", note: "Reassignment test only" };
    await saveWorkspaceDraft(fields, actorId);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id } })).toMatchObject({ customerId: otherCustomerId, customerType: "HO_KINH_DOANH", status: "DRAFT", generationKey: null });
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total);
    const posted = await saveInvoiceDocument(invoiceDocumentFields(fields), actorId, true);
    expect(await prisma.vatDemoInvoice.findUniqueOrThrow({ where: { invoiceId: id } })).toMatchObject({ snapshot: { buyer: { name: "Reassigned invoice test only", taxCode: "0320000000" } } });
    await resetInvoiceToDraft({ invoiceId: id }, actorId);
    const corrected = { ...fields, customerId, buyerAddress: "Corrected test address" };
    await saveWorkspaceDraft(corrected, actorId);
    await expect(saveInvoiceDocument(invoiceDocumentFields(fields), actorId, true)).rejects.toThrow("vừa được thay đổi");
    expect((await saveInvoiceDocument(invoiceDocumentFields(corrected), actorId, true)).number).toBe(posted.number);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id } })).toMatchObject({ customerId, customerType: "DOANH_NGHIEP" });
    const silence = vi.spyOn(console, "error").mockImplementation(() => {});
    try { await expect(recordPayment({ customerId: otherCustomerId, invoiceId: id, amount: 1, paidDate: new Date("2099-01-12"), period, kind: "PAYMENT" })).rejects.toThrow("không thuộc khách hàng"); } finally { silence.mockRestore(); }
    await recordPayment({ customerId, invoiceId: id, amount: 500_000, paidDate: new Date("2099-01-12"), period, kind: "PAYMENT", recordedById: actorId });
    expect(await prisma.paymentLedger.findFirstOrThrow({ where: { invoiceId: id } })).toMatchObject({ customerId, customerType: "DOANH_NGHIEP" });
    expect((await getFinanceMonthSummary(period)).receivables.total).toBe(baseline.receivables.total + 5_000_000n);
  });
});
