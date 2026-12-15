import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { invoiceDraftInputSchema } from "./invoice-draft";

export async function saveWorkspaceDraft(raw: unknown, actorUserId: string, transaction?: Prisma.TransactionClient) {
  const input = invoiceDraftInputSchema.parse(raw);
  const save = async (tx: Prisma.TransactionClient) => {
    // The client keeps the same ID when retrying a new draft; never create duplicates.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-draft-${input.invoiceId}`}))::text AS locked`;
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${input.invoiceId} FOR UPDATE`;
    const existing = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
    if (existing && (existing.deletedAt || existing.status !== "DRAFT" || existing.isOpening || existing.paidAmount !== 0n)) {
      throw new Error("Chỉ có thể sửa hóa đơn nháp chưa có thanh toán");
    }
    const customerChanged = Boolean(existing && existing.customerId !== input.customerId);
    const recurringScopeChanged = Boolean(existing && (customerChanged || existing.period !== input.period || (input.contractId !== undefined && existing.contractId !== input.contractId)));
    if (customerChanged && await tx.paymentLedger.findFirst({ where: { invoiceId: input.invoiceId, kind: { not: "REVERSAL" }, reversedById: null }, select: { id: true } })) {
      throw new Error("Hóa đơn còn khoản thu chưa đảo, không thể đổi khách hàng");
    }
    if (existing?.currency && existing.currency !== "VND") throw new Error("Hiện chỉ hỗ trợ hóa đơn VND");
    const customer = await tx.customer.findFirst({ where: { id: input.customerId, deletedAt: null }, select: { customerType: true } });
    if (!customer) throw new Error("Không tìm thấy khách hàng");
    if (input.contractId && !await tx.contract.findFirst({ where: { id: input.contractId, customerId: input.customerId, deletedAt: null, status: "ACTIVE" }, select: { id: true } })) throw new Error("Hợp đồng không thuộc khách hàng hoặc không còn hoạt động");
    const number = existing?.number ?? `DRAFT-${input.invoiceId}`;
    const data = {
      customerId: input.customerId, customerType: customer.customerType,
      amount: BigInt(input.amount), vatPercent: input.vatPercent,
      issueDate: input.issueDate ? new Date(input.issueDate) : null, dueDate: input.dueDate ? new Date(input.dueDate) : null,
      period: input.period, note: input.note || null, referenceCode: input.referenceCode || null,
      ...(input.contractId !== undefined ? { contractId: input.contractId } : customerChanged ? { contractId: null } : {}),
      // A moved draft must not occupy the old contract/period's recurring billing key.
      ...(recurringScopeChanged ? { generationKey: null } : {}),
    };
    if (existing) await tx.invoice.update({ where: { id: input.invoiceId }, data });
    else await tx.invoice.create({ data: { ...data, id: input.invoiceId, number, customerId: input.customerId, customerType: customer.customerType, status: "DRAFT" } });
    const snapshot = { version: 1, kind: "DRAFT_FORM", fields: input };
    const document = await tx.vatDemoInvoice.upsert({
      where: { invoiceId: input.invoiceId },
      create: { id: randomUUID(), invoiceId: input.invoiceId, number, snapshot, createdById: actorUserId },
      update: { number, snapshot },
    });
    await tx.auditLog.create({ data: {
      userId: actorUserId, action: existing ? "finance.invoice.saveDraft" : "finance.invoice.createDraft",
      entityType: "Invoice", entityId: input.invoiceId,
      detail: JSON.stringify({ amount: input.amount, documentId: document.id, status: "DRAFT", customerId: input.customerId, ...(recurringScopeChanged ? { previousCustomerId: existing?.customerId, previousContractId: existing?.contractId, previousPeriod: existing?.period, previousGenerationKey: existing?.generationKey } : {}) }),
    } });
    return { invoiceId: input.invoiceId, documentId: document.id, number, status: "DRAFT" as const };
  };
  return transaction ? save(transaction) : prisma.$transaction(save);
}
