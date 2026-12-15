import { hasEffectivePermission } from "@/lib/rbac";
import { NotificationService } from "@/modules/notifications/service";
import { randomBytes } from "node:crypto";
import { InvoiceStatus, PaymentLedgerKind, Prisma, type BankTransferTransaction } from "@prisma/client";
import { prisma } from "@/lib/db";
import { currentFinancePeriod } from "./report-period";
import { recordPaymentInTransaction } from "./service";
import { buildSePayQrUrl, getSePayTestConfig } from "./bank-transfer-config";
import { extractSePayPaymentCode, type SePayTransfer } from "./bank-transfer-schema";

type TransferConfig = ReturnType<typeof getSePayTestConfig>;
type InvoiceWithCustomer = Prisma.InvoiceGetPayload<{ include: { customer: true } }>;

export class BankTransferConflictError extends Error {
  constructor() {
    super("Giao dịch đã tồn tại nhưng dữ liệu webhook không khớp");
    this.name = "BankTransferConflictError";
  }
}

export type InvoiceQrPayment = {
  id: string;
  code: string;
  invoiceId: string;
  invoiceNumber: string | null;
  customerName: string;
  amount: string;
  bankName: string;
  accountNumber: string;
  holderName: string;
  qrUrl: string;
  environment: "TEST";
};

function sameBank(left: string, right: string) {
  return left.replace(/\s/g, "").toLowerCase() === right.replace(/\s/g, "").toLowerCase();
}

function isReceivable(invoice: InvoiceWithCustomer | null): invoice is InvoiceWithCustomer {
  return !!invoice && !invoice.deletedAt && !invoice.customer.deletedAt
    && invoice.status !== InvoiceStatus.DRAFT && !invoice.isOpening
    && (invoice.currency ?? "VND") === "VND" && invoice.amount > 0n;
}

async function lockInvoice(tx: Prisma.TransactionClient, invoiceId: string) {
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
  return tx.invoice.findUnique({ where: { id: invoiceId }, include: { customer: true } });
}

async function lockTransfer(tx: Prisma.TransactionClient, externalId: string) {
  // The claim, allocation, ledger and audit all commit (or roll back) together.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"sepay:TEST:" + externalId}))::text AS locked`;
}

/** The QR always describes the current remaining balance; its code identifies one invoice. */
export async function createInvoicePaymentRequest(invoiceId: string, actorId: string): Promise<InvoiceQrPayment> {
  const config = getSePayTestConfig();
  return prisma.$transaction(async (tx) => {
    const invoice = await lockInvoice(tx, invoiceId);
    if (!isReceivable(invoice)) throw new Error("Chỉ tạo QR cho hóa đơn VND đã xác nhận, còn hiệu lực và không phải số dư đầu kỳ");
    const remaining = invoice.amount - invoice.paidAmount;
    if (remaining <= 0n) throw new Error("Hóa đơn đã được thanh toán đầy đủ");

    let request = await tx.financePaymentRequest.findFirst({
      where: {
        invoiceId, status: "OPEN", customerId: invoice.customerId,
        invoiceAmount: invoice.amount, invoiceSentAt: invoice.sentAt,
        accountNumber: config.accountNumber, bankName: config.bankName,
      },
      orderBy: { createdAt: "desc" },
    });
    if (!request) {
      await tx.financePaymentRequest.updateMany({ where: { invoiceId, status: "OPEN" }, data: { status: "CANCELLED" } });
      request = await tx.financePaymentRequest.create({ data: {
        code: `KL${randomBytes(8).toString("hex").toUpperCase()}`,
        invoiceId, customerId: invoice.customerId, invoiceAmount: invoice.amount,
        invoiceSentAt: invoice.sentAt, bankName: config.bankName, accountNumber: config.accountNumber,
      } });
      await tx.auditLog.create({ data: {
        userId: actorId, action: "finance.transfer.paymentRequestCreated",
        entityType: "FinancePaymentRequest", entityId: request.id,
        detail: JSON.stringify({ environment: "TEST", invoiceId, amount: remaining.toString(), code: request.code }),
      } });
    }
    return {
      id: request.id, code: request.code, invoiceId, invoiceNumber: invoice.number,
      customerName: invoice.customer.name, amount: remaining.toString(),
      bankName: config.bankName, accountNumber: config.accountNumber, holderName: config.holderName,
      qrUrl: buildSePayQrUrl(config, { code: request.code, amount: remaining.toString() }),
      environment: "TEST",
    };
  });
}

export async function getInvoiceTransferStatus(invoiceId: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId }, include: { customer: { select: { deletedAt: true } } },
  });
  if (!invoice || invoice.deletedAt || invoice.customer.deletedAt) throw new Error("Không tìm thấy hóa đơn");
  const latest = await prisma.bankTransferTransaction.findFirst({
    where: { environment: "TEST", status: "RECORDED", paymentLedger: { invoiceId, deletedAt: null, reversedById: null } },
    orderBy: { transactionDate: "desc" }, select: { transactionDate: true },
  });
  return {
    invoiceId, status: invoice.status, amount: invoice.amount.toString(), paidAmount: invoice.paidAmount.toString(),
    remaining: (invoice.amount > invoice.paidAmount ? invoice.amount - invoice.paidAmount : 0n).toString(),
    latestPaymentAt: latest?.transactionDate.toISOString() ?? null,
  };
}

function ignoredReason(event: SePayTransfer, config: TransferConfig) {
  if (event.transferType !== "in") return "Giao dịch chuyển tiền ra không phải khoản thu";
  if (event.accountNumber !== config.accountNumber) return "Giao dịch không vào tài khoản nhận đã cấu hình";
  if (!sameBank(event.gateway, config.bankName)) return "Ngân hàng nhận không khớp cấu hình";
  return null;
}

function matchesDuplicate(
  saved: BankTransferTransaction, event: SePayTransfer,
) {
  return saved.amount === event.transferAmount && saved.accountNumber === event.accountNumber
    && sameBank(saved.bankName, event.gateway) && saved.transferType === event.transferType
    && saved.content === event.content && saved.referenceCode === event.referenceCode
    && saved.transactionDate.getTime() === event.transactionDate.getTime();
}

async function markUnmatched(tx: Prisma.TransactionClient, id: string, reason: string, paymentRequestId?: string) {
  await tx.bankTransferTransaction.update({ where: { id }, data: {
    status: "PENDING_MATCH", matchReason: reason, ...(paymentRequestId ? { paymentRequestId } : {}),
  } });
  return { id, status: "PENDING_MATCH" as const, duplicate: false, reason };
}

/** Called only after API-key authentication and Zod validation by the webhook endpoint. */
export async function handleSePayTransfer(event: SePayTransfer) {
  const config = getSePayTestConfig();
  const result = await prisma.$transaction(async (tx) => {
    await lockTransfer(tx, event.id);
    const existing = await tx.bankTransferTransaction.findUnique({
      where: { provider_environment_externalId: { provider: "SEPAY", environment: "TEST", externalId: event.id } },
    });
    if (existing) {
      if (!matchesDuplicate(existing, event)) throw new BankTransferConflictError();
      return { id: existing.id, status: existing.status, duplicate: true, reason: existing.matchReason ?? undefined };
    }

    const ignore = ignoredReason(event, config);
    const transfer = await tx.bankTransferTransaction.create({ data: {
      provider: "SEPAY", environment: "TEST", externalId: event.id,
      referenceCode: event.referenceCode, bankName: event.gateway, accountNumber: event.accountNumber,
      content: event.content, transferType: event.transferType, amount: event.transferAmount,
      transactionDate: event.transactionDate, status: ignore ? "IGNORED" : "PENDING_MATCH",
      matchReason: ignore,
    } });
    await tx.auditLog.create({ data: {
      action: "finance.transfer.received", entityType: "BankTransferTransaction", entityId: transfer.id,
      detail: JSON.stringify({ environment: "TEST", externalId: event.id, amount: event.transferAmount.toString(), ignored: !!ignore }),
    } });
    if (ignore) return { id: transfer.id, status: "IGNORED" as const, duplicate: false, reason: ignore };

    const code = extractSePayPaymentCode(event.code, event.content);
    if (!code) return markUnmatched(tx, transfer.id, "Không có một mã thanh toán hợp lệ duy nhất trong giao dịch");
    let request = await tx.financePaymentRequest.findUnique({ where: { code } });
    if (!request || request.status !== "OPEN") return markUnmatched(tx, transfer.id, "Mã thanh toán không tồn tại hoặc đã bị hủy", request?.id);
    if (request.accountNumber !== config.accountNumber || !sameBank(request.bankName, config.bankName)) {
      return markUnmatched(tx, transfer.id, "Mã thanh toán được tạo bằng tài khoản nhận cũ; cần đối soát", request.id);
    }

    const invoice = await lockInvoice(tx, request.invoiceId);
    // Reset/reconfirm also locks the invoice. Re-read after acquiring that lock so a
    // request cancelled by a concurrent reset can never be allocated from a stale object.
    request = await tx.financePaymentRequest.findUnique({ where: { code } });
    if (!request || request.status !== "OPEN") return markUnmatched(tx, transfer.id, "Mã thanh toán không tồn tại hoặc đã bị hủy", request?.id);
    if (!isReceivable(invoice)
      || invoice.customerId !== request.customerId || invoice.amount !== request.invoiceAmount
      || (invoice.sentAt?.getTime() ?? null) !== (request.invoiceSentAt?.getTime() ?? null)) {
      return markUnmatched(tx, transfer.id, "Thông tin hóa đơn đã thay đổi hoặc không còn hợp lệ; cần đối soát", request.id);
    }
    const manualReceipt = await tx.paymentLedger.findFirst({ where: {
      invoiceId: invoice.id, deletedAt: null, reversedById: null,
      kind: { in: [PaymentLedgerKind.PAYMENT, PaymentLedgerKind.PREPAID] },
      recordedById: { not: null }, bankTransfer: null, createdAt: { gte: request.createdAt },
    }, select: { id: true } });
    if (manualReceipt) {
      return markUnmatched(tx, transfer.id, "Hóa đơn đã có khoản thu nhập tay sau khi tạo QR; kiểm tra để tránh ghi nhận hai lần", request.id);
    }

    const ledger = await recordPaymentInTransaction(tx, {
      customerId: invoice.customerId, invoiceId: invoice.id, amount: event.transferAmount,
      paidDate: event.transactionDate, period: currentFinancePeriod(event.transactionDate), kind: PaymentLedgerKind.PAYMENT, paymentChannel: "BANK_TRANSFER",
      note: `[SePay TEST] Giao dịch ${event.id}; mã ${code}. ${event.content}`,
    });
    await tx.bankTransferTransaction.update({ where: { id: transfer.id }, data: {
      status: "RECORDED", paymentRequestId: request.id, paymentLedgerId: ledger.id, processedAt: new Date(), matchReason: null,
    } });
    await tx.auditLog.create({ data: {
      action: "finance.transfer.autoRecorded", entityType: "BankTransferTransaction", entityId: transfer.id,
      detail: JSON.stringify({ environment: "TEST", invoiceId: invoice.id, ledgerId: ledger.id, prepaidDelta: ledger.prepaidDelta?.toString() }),
    } });
    return { id: transfer.id, status: "RECORDED" as const, duplicate: false, invoiceId: invoice.id };
  }, { timeout: 20_000 });
  if (!result.duplicate && (result.status === "PENDING_MATCH" || result.status === "RECORDED")) {
    try {
      const users = await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, role: true } });
      const recipients = await Promise.all(users.map(async (user) => await hasEffectivePermission(user.id, "finance.invoice", user.role) ? user.id : null));
      const invoiceId = "invoiceId" in result ? result.invoiceId : undefined;
      await NotificationService.emit({
        recipientIds: recipients, type: invoiceId ? "PAYMENT_RECORDED" : "BANK_TRANSFER_UNMATCHED",
        title: invoiceId ? "Đã ghi nhận khoản thu SePay" : "Giao dịch SePay chờ đối soát",
        body: `Giao dịch ${event.id} — ${event.transferAmount.toLocaleString("vi-VN")} đ`,
        link: invoiceId ? "/finance/invoices/" + invoiceId : "/finance",
        dedupeKey: "sepay:transfer:" + result.id,
      });
    } catch (error) {
      console.error("[SePay] Không thể phát thông báo sau đối soát", error);
    }
  }
  return result;
}

export async function listBankTransfers() {
  const transfers = await prisma.bankTransferTransaction.findMany({
    where: { provider: "SEPAY", environment: "TEST" }, orderBy: { createdAt: "desc" }, take: 100,
    include: { paymentLedger: { select: { invoiceId: true, invoice: { select: { number: true } } } } },
  });
  return transfers.map((transfer) => ({
    id: transfer.id, externalId: transfer.externalId, referenceCode: transfer.referenceCode,
    bankName: transfer.bankName, accountNumber: transfer.accountNumber, content: transfer.content,
    amount: transfer.amount.toString(), transferType: transfer.transferType, transactionDate: transfer.transactionDate.toISOString(),
    status: transfer.status, matchReason: transfer.matchReason,
    invoiceId: transfer.paymentLedger?.invoiceId ?? null, invoiceNumber: transfer.paymentLedger?.invoice?.number ?? null,
  }));
}

/** A pending event never guesses a customer. An authorized reviewer explicitly chooses an invoice. */
export async function reconcileBankTransfer(input: { transferId: string; invoiceId: string; note: string }, actorId: string) {
  const config = getSePayTestConfig();
  return prisma.$transaction(async (tx) => {
    const initial = await tx.bankTransferTransaction.findUnique({ where: { id: input.transferId } });
    if (!initial) throw new Error("Không tìm thấy giao dịch chuyển khoản");
    await lockTransfer(tx, initial.externalId);
    const transfer = await tx.bankTransferTransaction.findUnique({ where: { id: input.transferId } });
    if (!transfer || transfer.status !== "PENDING_MATCH" || transfer.paymentLedgerId) throw new Error("Giao dịch không còn chờ đối soát hoặc đã được ghi nhận");
    if (transfer.provider !== "SEPAY" || transfer.environment !== "TEST" || transfer.transferType !== "in"
      || transfer.accountNumber !== config.accountNumber || !sameBank(transfer.bankName, config.bankName) || transfer.amount <= 0n) {
      throw new Error("Không thể ghi thu giao dịch ngoài môi trường TEST hoặc sai tài khoản nhận");
    }
    const invoice = await lockInvoice(tx, input.invoiceId);
    if (!isReceivable(invoice)) throw new Error("Hóa đơn đối soát không còn hiệu lực, chưa xác nhận hoặc không phải hóa đơn VND");
    const ledger = await recordPaymentInTransaction(tx, {
      customerId: invoice.customerId, invoiceId: invoice.id, amount: transfer.amount,
      paidDate: transfer.transactionDate, period: currentFinancePeriod(transfer.transactionDate), kind: PaymentLedgerKind.PAYMENT, paymentChannel: "BANK_TRANSFER",
      note: `[SePay TEST] Đối soát giao dịch ${transfer.externalId}. ${input.note}`,
      recordedById: actorId,
    });
    await tx.bankTransferTransaction.update({ where: { id: transfer.id }, data: {
      status: "RECORDED", paymentLedgerId: ledger.id, processedAt: new Date(), reconciledById: actorId, matchReason: null,
    } });
    await tx.auditLog.create({ data: {
      userId: actorId, action: "finance.transfer.reconciled", entityType: "BankTransferTransaction", entityId: transfer.id,
      detail: JSON.stringify({ environment: "TEST", invoiceId: invoice.id, ledgerId: ledger.id, note: input.note, prepaidDelta: ledger.prepaidDelta?.toString() }),
    } });
    return { id: transfer.id, status: "RECORDED" as const, invoiceId: invoice.id };
  }, { timeout: 20_000 });
}
