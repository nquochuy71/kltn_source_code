import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { InvoiceStatus, type Prisma } from "@prisma/client";
import { invoiceBusinessDate, invoiceDocumentInputSchema } from "./invoice-workflow";
import { buildInvoiceDataSnapshot, invoiceDataSnapshotSchema } from "./invoice-data";
import { invoiceDraftInputSchema } from "./invoice-draft";
import { saveWorkspaceDraft } from "./invoice-draft-service";
import { invoiceDocumentFields } from "./invoice-field-errors";
import { addInvoiceVat } from "./invoice-price";
import { z } from "zod";
import { assertInvoiceContractPricing } from "./invoice-contract-pricing";
import { isMisaPublicationLocked } from "./misa-outcome";

export const resetInvoiceInputSchema = z.object({ invoiceId: z.string().trim().min(1).max(100) }).strict();

/** Undo receivable posting, never silently undo cash receipts. */
export async function resetInvoiceToDraft(raw: unknown, actorUserId: string) {
  const { invoiceId } = resetInvoiceInputSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, deletedAt: null, customer: { deletedAt: null } }, include: { vatDemo: true, misaIssue: { select: { status: true, attemptedAt: true } } } });
    if (!invoice) throw new Error("Không tìm thấy hóa đơn");
    if (isMisaPublicationLocked(invoice.misaIssue)) throw new Error("Hóa đơn đang chờ, đã gửi MISA hoặc chưa rõ kết quả. Không được đặt lại thành nháp; cần xử lý nghiệp vụ hóa đơn điện tử riêng.");
    if (invoice.isOpening || (invoice.currency && invoice.currency !== "VND")) throw new Error("Chỉ hỗ trợ đặt lại hóa đơn bán dịch vụ VND thành nháp");
    if (invoice.status === "DRAFT") return { invoiceId, alreadyDraft: true };
    if (invoice.paidAmount !== 0n || invoice.status !== "POSTED") throw new Error("Hóa đơn đã có thanh toán. Cần đảo khoản thu trong sổ nhật ký thu tiền trước khi đặt lại thành nháp.");
    const payment = await tx.paymentLedger.findFirst({ where: { invoiceId, kind: { not: "REVERSAL" }, reversedById: null }, select: { id: true } });
    if (payment) throw new Error("Hóa đơn còn khoản thu chưa được đảo. Cần xử lý trong sổ nhật ký thu tiền trước.");
    if (invoice.vatDemo) {
      const snapshot = invoiceDataSnapshotSchema.safeParse(invoice.vatDemo.snapshot);
      if (!snapshot.success) throw new Error("Bản hóa đơn đã lưu không hợp lệ. Cần kiểm tra dữ liệu trước khi hoàn tác.");
      const saved = snapshot.data;
      const fields = invoiceDraftInputSchema.parse({
        invoiceId, customerId: invoice.customerId, contractId: invoice.contractId,
        sellerName: saved.seller.name, sellerTaxCode: saved.seller.taxCode, sellerAddress: saved.seller.address,
        sellerPhone: saved.seller.phone, sellerBankAccount: saved.seller.bankAccount,
        buyerAddress: saved.buyer.address, description: saved.description, paymentMethod: saved.paymentMethod,
        issueDate: invoice.issueDate ? invoiceBusinessDate(invoice.issueDate) : "", dueDate: invoice.dueDate ? invoiceBusinessDate(invoice.dueDate) : "",
        period: invoice.period ?? saved.period ?? saved.issueDate.slice(0, 7),
        amount: invoice.amount.toString(), vatPercent: invoice.vatPercent ?? saved.vatPercent,
        // Preserve legacy inclusive rounding if it cannot be reproduced from an integer net price.
        netAmount: addInvoiceVat(BigInt(saved.net), saved.vatPercent).gross === invoice.amount ? saved.net : undefined,
        referenceCode: invoice.referenceCode ?? "", note: invoice.note ?? "",
      });
      await tx.vatDemoInvoice.update({ where: { invoiceId }, data: { snapshot: { version: 1, kind: "DRAFT_FORM", fields } } });
    }
    // An old QR must not start collecting for a re-edited customer or amount.
    await tx.financePaymentRequest.updateMany({ where: { invoiceId, status: "OPEN" }, data: { status: "CANCELLED" } });
    await tx.invoice.update({ where: { id: invoiceId }, data: { status: "DRAFT", sentAt: null, sentById: null, paidDate: null } });
    await tx.auditLog.create({ data: {
      userId: actorUserId, action: "finance.invoice.resetToDraft", entityType: "Invoice", entityId: invoiceId,
      detail: JSON.stringify({ previousStatus: invoice.status, number: invoice.number, amount: invoice.amount.toString(), previousSentAt: invoice.sentAt, previousSentById: invoice.sentById, previousSnapshot: invoice.vatDemo?.snapshot ?? null }),
    } });
    return { invoiceId, alreadyDraft: false };
  });
}

/** One invoice: draft details -> confirmed receivable -> separate payments. */
export async function saveInvoiceDocument(raw: unknown, actorUserId: string, confirm = false, transaction?: Prisma.TransactionClient) {
  const input = invoiceDocumentInputSchema.parse(raw);
  const save = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${input.invoiceId} FOR UPDATE`;
    const invoice = await tx.invoice.findFirst({
      where: { id: input.invoiceId, deletedAt: null, customer: { deletedAt: null } },
      include: { customer: { select: { name: true, taxCode: true } }, vatDemo: true },
    });
    if (!invoice) throw new Error("Không tìm thấy hóa đơn");
    if (input.customerId && input.customerId !== invoice.customerId) throw new Error("Khách hàng của hóa đơn vừa được thay đổi. Vui lòng tải lại trước khi xác nhận.");
    if (invoice.status !== "DRAFT") {
      // A repeated confirmation is read-only. Never fill or replace posted invoice data.
      if (confirm && invoice.vatDemo) return { id: invoice.vatDemo.id, number: invoice.number ?? invoice.vatDemo.number, alreadyConfirmed: true, status: invoice.status };
      throw new Error("Hóa đơn đã xác nhận hoặc đã thanh toán. Không được sửa hay bổ sung dữ liệu trực tiếp trên chứng từ này.");
    }
    if (invoice.isOpening) throw new Error("Số dư đầu kỳ không phải hóa đơn bán dịch vụ");
    if (invoice.currency && invoice.currency !== "VND") throw new Error("Hiện chỉ hỗ trợ hóa đơn VND");
    if (invoice.paidAmount !== 0n) throw new Error("Hóa đơn nháp đã có thanh toán, cần kiểm tra dữ liệu");
    if (!input.period) throw new Error("Hóa đơn nháp phải có kỳ phí");
    let number = invoice.number ?? `DRAFT-${invoice.id}`;
    if (confirm) {
      const year = input.issueDate.slice(0, 4);
      const reserved = /^INV-(\d{4})-\d{6}$/.exec(number);
      if (reserved && reserved[1] !== year) throw new Error("Hóa đơn đã cấp số phải giữ ngày lập trong cùng năm. Hãy tạo hóa đơn nháp mới nếu cần đổi năm.");
      if (!reserved) {
        const prefix = `INV-${year}-`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-invoice-${year}`}))::text AS locked`;
        const [sequence] = await tx.$queryRaw<Array<{ maximum: number | null }>>`
          SELECT MAX(RIGHT(number, 6)::integer) AS maximum FROM invoices
          WHERE number ~ ${`^INV-${year}-[0-9]{6}$`}
        `;
        const next = (sequence?.maximum ?? 0) + 1;
        if (next > 999999) throw new Error("Đã hết dải số hóa đơn trong năm");
        number = `${prefix}${String(next).padStart(6, "0")}`;
      }
    }
    const snapshot = buildInvoiceDataSnapshot(input, {
      ...invoice, number, period: input.period,
      amount: BigInt(input.amount), vatPercent: input.vatPercent,
    });
    const documentId = invoice.vatDemo?.id ?? randomUUID();
    const document = await tx.vatDemoInvoice.upsert({
      where: { invoiceId: invoice.id },
      create: { id: documentId, invoiceId: invoice.id, number, snapshot, createdById: actorUserId },
      update: { number, snapshot },
    });
    await tx.invoice.update({ where: { id: invoice.id }, data: {
      number, amount: BigInt(input.amount), vatPercent: input.vatPercent,
      issueDate: new Date(input.issueDate), dueDate: new Date(input.dueDate), period: input.period,
      ...(confirm ? { status: "POSTED", sentAt: new Date(), sentById: actorUserId } : {}),
    } });
    await tx.auditLog.create({ data: {
      userId: actorUserId,
      action: confirm ? "finance.invoice.confirm" : "finance.invoice.saveDraft",
      entityType: "Invoice", entityId: invoice.id,
      detail: JSON.stringify({ internalReference: number, documentId: document.id, amount: snapshot.gross, vat: snapshot.vat, externalIssuance: "NOT_REQUESTED", purpose: "RECEIVABLE_DATA" }),
    } });
    return { id: document.id, number, alreadyConfirmed: false, status: confirm ? InvoiceStatus.POSTED : InvoiceStatus.DRAFT };
  };
  return transaction ? save(transaction) : prisma.$transaction(save);
}

/** Save the current form and post it atomically; no separate draft-save step in the workspace. */
export async function confirmWorkspaceInvoice(raw: unknown, actorUserId: string) {
  const input = invoiceDraftInputSchema.parse(raw);
  const document = invoiceDocumentInputSchema.parse(invoiceDocumentFields(input));
  return prisma.$transaction(async (tx) => {
    // Use the same lock order as draft edits; repeated confirmations must remain read-only.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-draft-${input.invoiceId}`}))::text AS locked`;
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${input.invoiceId} FOR UPDATE`;
    const existing = await tx.invoice.findUnique({ where: { id: input.invoiceId }, select: { status: true } });
    if (existing && existing.status !== "DRAFT") return saveInvoiceDocument(document, actorUserId, true, tx);
    await assertInvoiceContractPricing(input, tx);
    await saveWorkspaceDraft(input, actorUserId, tx);
    return saveInvoiceDocument(document, actorUserId, true, tx);
  });
}
