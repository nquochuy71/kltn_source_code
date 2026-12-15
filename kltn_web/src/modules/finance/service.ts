import { invoiceNotificationLink } from "@/modules/notifications/business-events";
import { prisma } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { InvoiceStatus, PaymentLedgerKind, PaymentChannel, Prisma, CustomerType } from "@prisma/client";
import { notify } from "@/lib/push";
import { audit } from "@/lib/audit";
import { financeMonthRange } from "./report-period";
import { invoiceStateWhere, type InvoiceStateFilters } from "./invoice-query";
import { invoiceDayStart, invoicePaymentStatus, invoiceRemainingAmount, isInvoiceOverdue } from "./invoice-status";
import {
  evaluateRecurringInvoiceEligibility,
  parseInvoicePeriod,
  recurringInvoiceGenerationKey,
  resolveRecurringInvoicePricing,
} from "./recurring-invoice";

// Interfaces for filters
export interface InvoiceFilters extends InvoiceStateFilters {
  customerId?: string;
  period?: string; // YYYY-MM
  customerType?: CustomerType | "REVIEW";
  search?: string;
  page?: number;
  limit?: number;
}

export interface PaymentLedgerFilters {
  customerId?: string;
  period?: string; // YYYY-MM
  paidMonth?: string;
  kind?: PaymentLedgerKind;
  customerType?: CustomerType | "REVIEW";
  search?: string;
  page?: number;
  limit?: number;
}

/**
 * Lấy danh sách hóa đơn phải thu kèm phân trang
 */
export async function getInvoices(filters: InvoiceFilters = {}) {
  const now = new Date();
  const page = filters.page || 1;
  const limit = filters.limit || 10;
  const skip = (page - 1) * limit;

  const whereClause: Prisma.InvoiceWhereInput = {
    deletedAt: null,
    ...invoiceStateWhere(filters, now),
  };

  if (filters.customerId) {
    whereClause.customerId = filters.customerId;
  }
  if (filters.period) {
    whereClause.period = filters.period;
  }
  if (filters.customerType) {
    if (filters.customerType === "REVIEW") {
      whereClause.customerType = null;
    } else {
      whereClause.customerType = filters.customerType;
    }
  }
  if (filters.search) {
    whereClause.OR = [
      { number: { contains: filters.search, mode: "insensitive" } },
      { referenceCode: { contains: filters.search, mode: "insensitive" } },
      {
        customer: {
          OR: [
            { name: { contains: filters.search, mode: "insensitive" } },
            { taxCode: { contains: filters.search, mode: "insensitive" } },
          ],
        },
      },
    ];
  }

  try {
    const [items, total] = await Promise.all([
      prisma.invoice.findMany({
        where: whereClause,
        include: {
          customer: { select: { id: true, name: true, taxCode: true, prepaidBalance: true } },
          contract: { select: { id: true, contractCode: true } },
          vatDemo: { select: { id: true, number: true } },
        },
        orderBy: { issueDate: "desc" },
        skip,
        take: limit,
      }),
      prisma.invoice.count({ where: whereClause }),
    ]);

    // Serialize BigInt to number/string for client compatibility
    const serializedItems = items.map((item) => ({
      ...item,
      amount: Number(item.amount),
      paidAmount: Number(item.paidAmount),
      paymentStatus: invoicePaymentStatus(item),
      isOverdue: isInvoiceOverdue(item, now),
      customer: {
        ...item.customer,
        prepaidBalance: Number(item.customer.prepaidBalance),
      },
    }));

    return {
      items: serializedItems,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  } catch (error) {
    console.error("Error in getInvoices:", error);
    throw new Error("Không thể truy vấn danh sách hóa đơn");
  }
}

/**
 * Lấy danh sách sổ nhật ký thu tiền append-only
 */
export async function getPaymentLedgers(filters: PaymentLedgerFilters = {}) {
  const page = filters.page || 1;
  const limit = filters.limit || 10;
  const skip = (page - 1) * limit;

  const whereClause: Prisma.PaymentLedgerWhereInput = {
    deletedAt: null,
  };
  if (filters.paidMonth) whereClause.paidDate = financeMonthRange(filters.paidMonth);

  if (filters.customerId) {
    whereClause.customerId = filters.customerId;
  }
  if (filters.period) {
    whereClause.period = filters.period;
  }
  if (filters.kind) {
    whereClause.kind = filters.kind;
  }
  if (filters.customerType) {
    if (filters.customerType === "REVIEW") {
      whereClause.customerType = null;
    } else {
      whereClause.customerType = filters.customerType;
    }
  }
  if (filters.search) {
    const search = filters.search.trim();
    whereClause.OR = [
      { id: { contains: search, mode: "insensitive" } },
      { note: { contains: search, mode: "insensitive" } },
      {
        customer: {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { taxCode: { contains: search, mode: "insensitive" } },
          ],
        },
      },
      {
        invoice: {
          OR: [
            { number: { contains: search, mode: "insensitive" } },
            { referenceCode: { contains: search, mode: "insensitive" } },
          ],
        },
      },
      { recordedBy: { name: { contains: search, mode: "insensitive" } } },
    ];
  }

  try {
    const [items, total] = await Promise.all([
      prisma.paymentLedger.findMany({
        where: whereClause,
        include: {
          customer: { select: { id: true, name: true, taxCode: true } },
          invoice: { select: { id: true, number: true } },
          recordedBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              department: { select: { name: true } },
              position: { select: { name: true } },
              employeeProfile: { select: { position: true, avatarKey: true } },
            },
          },
        },
        orderBy: { paidDate: "desc" },
        skip,
        take: limit,
      }),
      prisma.paymentLedger.count({ where: whereClause }),
    ]);

    const serializedItems = items.map((item) => ({
      ...item,
      amount: Number(item.amount),
      prepaidDelta: item.prepaidDelta === null ? null : Number(item.prepaidDelta),
      recordedBy: item.recordedBy
        ? {
            id: item.recordedBy.id,
            name: item.recordedBy.name,
            email: item.recordedBy.email,
            role: item.recordedBy.role,
            department: item.recordedBy.department?.name ?? null,
            position: item.recordedBy.position?.name ?? item.recordedBy.employeeProfile?.position ?? null,
            avatarUrl: item.recordedBy.employeeProfile?.avatarKey ? `/api/files/${item.recordedBy.employeeProfile.avatarKey}` : null,
          }
        : null,
    }));

    return {
      items: serializedItems,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  } catch (error) {
    console.error("Error in getPaymentLedgers:", error);
    throw new Error("Không thể truy vấn nhật ký thu tiền");
  }
}

/**
 * Tạo hóa đơn phải thu mới (thường dùng ad-hoc hoặc import MISA)
 */
export async function createInvoice(data: {
  customerId: string;
  contractId?: string;
  number?: string;
  amount: number;
  issueDate: Date;
  dueDate?: Date;
  period?: string;
  vatPercent?: number;
  note?: string;
  isOpening?: boolean;
  referenceCode?: string;
  actorUserId?: string;
}) {
  try {
    const invoice = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: data.customerId }, select: { customerType: true, deletedAt: true } });
      if (!customer || customer.deletedAt) throw new Error("Không tìm thấy khách hàng");
      const created = await tx.invoice.create({
        data: {
          customerId: data.customerId,
          customerType: customer.customerType,
          contractId: data.contractId || null,
          number: data.isOpening ? (data.number || `OPENING-${randomUUID()}`) : `DRAFT-${randomUUID()}`,
          amount: BigInt(data.amount),
          issueDate: data.issueDate,
          dueDate: data.dueDate || new Date(data.issueDate.getTime() + 15 * 24 * 60 * 60 * 1000),
          status: data.isOpening ? InvoiceStatus.POSTED : InvoiceStatus.DRAFT,
          period: data.period || `${data.issueDate.getFullYear()}-${String(data.issueDate.getMonth() + 1).padStart(2, "0")}`,
          vatPercent: data.vatPercent ?? 8,
          note: data.note || null,
          isOpening: data.isOpening || false,
          referenceCode: data.referenceCode || data.number || null,
        },
      });
      if (data.actorUserId) await tx.auditLog.create({ data: {
        userId: data.actorUserId, action: data.isOpening ? "finance.openingBalance.create" : "finance.invoice.createDraft", entityType: "Invoice", entityId: created.id,
        detail: JSON.stringify({ amount: created.amount.toString(), status: created.status }),
      } });
      return created;
    });

    return {
      ...invoice,
      amount: Number(invoice.amount),
      paidAmount: Number(invoice.paidAmount),
    };
  } catch (error) {
    console.error("Error in createInvoice:", error);
    throw new Error("Lỗi khi tạo hóa đơn mới");
  }
}

/**
 * Ghi nhận thu tiền (Payment Ledger Entry) - Gạch nợ hóa đơn & Tích lũy prepaid balance
 */
export type PaymentRecordInput = {
  customerId: string;
  invoiceId?: string;
  amount: number | bigint; // số tiền thu thực tế, giữ nguyên độ chính xác VND
  paidDate: Date;
  period: string; // YYYY-MM
  kind: PaymentLedgerKind;
  paymentChannel?: PaymentChannel;
  note?: string;
  recordedById?: string;
};

/** Reuse the allocation in the caller's transaction (including webhook idempotency). */
export async function recordPaymentInTransaction(tx: Prisma.TransactionClient, data: PaymentRecordInput) {
  if (typeof data.amount === "number" && (!Number.isSafeInteger(data.amount) || data.amount <= 0)) {
    throw new Error("Số tiền thu phải là số nguyên dương hợp lệ");
  }
  const amount = BigInt(data.amount);
  if (amount <= 0n) throw new Error("Số tiền thu phải lớn hơn 0");
  // 1. Kiểm tra khách hàng
  const customer = await tx.customer.findUnique({
    where: { id: data.customerId },
  });
  if (!customer || customer.deletedAt) throw new Error("Không tìm thấy khách hàng");

  let prepaidDelta = 0n;
  const targetInvoiceId = data.invoiceId;

  // 2. Nếu có hóa đơn được chọn
  if (targetInvoiceId) {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${targetInvoiceId} FOR UPDATE`;
    const invoice = await tx.invoice.findUnique({
      where: { id: targetInvoiceId },
    });
    if (!invoice) throw new Error("Không tìm thấy hóa đơn");

    if (invoice.customerId !== data.customerId) throw new Error("Hóa đơn không thuộc khách hàng đã chọn");
    if (invoice.deletedAt) throw new Error("Hóa đơn đã bị xóa");
    if (invoice.status === InvoiceStatus.DRAFT) throw new Error("Không thể thu tiền cho khoản phải thu chưa được xác nhận");

    const remainingNeeded = invoice.amount > invoice.paidAmount ? invoice.amount - invoice.paidAmount : 0n;
    const actualGachNo = amount > remainingNeeded ? remainingNeeded : amount;

    // Cập nhật số tiền đã gạch nợ trên hóa đơn
    const nextPaidAmount = invoice.paidAmount + actualGachNo;
    const paidDateValue = nextPaidAmount >= invoice.amount ? data.paidDate : null;

    await tx.invoice.update({
      where: { id: targetInvoiceId },
      data: {
        paidAmount: nextPaidAmount,
        paidDate: paidDateValue,
      },
    });

    // Tính số tiền nộp dư (nếu có) để cộng vào số dư trả trước (prepaidBalance) của khách hàng
    const excess = amount - actualGachNo;
    prepaidDelta = excess;
    if (excess > 0n) {
      await tx.customer.update({
        where: { id: data.customerId },
        data: {
          prepaidBalance: { increment: excess },
        },
      });
    }

  } else {
    prepaidDelta = amount;
    // Nếu không chỉ định hóa đơn -> toàn bộ số tiền ghi nhận vào số dư trả trước của khách hàng
    await tx.customer.update({
      where: { id: data.customerId },
      data: {
        prepaidBalance: { increment: amount },
      },
    });
  }

  // 4. Tạo bản ghi nhật ký sổ thu tiền
  const ledgerEntry = await tx.paymentLedger.create({
    data: {
      customerId: data.customerId,
      customerType: customer.customerType,
      invoiceId: targetInvoiceId || null,
      paidDate: data.paidDate,
      amount,
      prepaidDelta,
      period: data.period,
      kind: data.kind,
      paymentChannel: data.paymentChannel ?? null,
      note: data.note || null,
      recordedById: data.recordedById || null,
    },
  });

  await tx.auditLog.create({ data: {
    userId: data.recordedById ?? null,
    action: "finance.payment.recorded",
    entityType: "PaymentLedger",
    entityId: ledgerEntry.id,
    detail: JSON.stringify({ amount: String(data.amount), prepaidDelta: String(prepaidDelta), paymentChannel: data.paymentChannel ?? null }),
  } });

  return ledgerEntry;
}

export async function recordPayment(data: Omit<PaymentRecordInput, "amount"> & { amount: number }) {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const ledgerEntry = await recordPaymentInTransaction(tx, data);
      return {
        ...ledgerEntry,
        amount: Number(ledgerEntry.amount),
        prepaidDelta: Number(ledgerEntry.prepaidDelta),
      };
    });
    try {
      const customer = await prisma.customer.findUnique({ where: { id: data.customerId }, select: { name: true, managerId: true, assigneeId: true } });
      if (customer) for (const id of new Set([customer.managerId, customer.assigneeId])) {
        if (!id || id === data.recordedById) continue;
        const link = await invoiceNotificationLink(id, data.customerId, data.invoiceId ?? undefined);
        if (link) await notify(id, { type: "PAYMENT_RECORDED", title: "Đã ghi nhận khoản thu", body: `${customer.name}: ${data.amount.toLocaleString("vi-VN")} đ`, link, dedupeKey: `payment:${result.id}` });
      }
    } catch (error) { console.error("[notifications] Không thể thông báo khoản thu", error); }
    return result;
  } catch (error) {
    console.error("Error in recordPayment:", error);
    throw error;
  }
}

/**
 * Thực hiện bút toán đảo (Reversal Payment) để điều chỉnh sai sót
 */
export async function reversePayment(paymentId: string, reason: string, recordedById?: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      // 1. Tìm bản ghi thanh toán gốc
      const originalPayment = await tx.paymentLedger.findUnique({
        where: { id: paymentId },
      });

      if (!originalPayment) throw new Error("Không tìm thấy giao dịch thanh toán gốc");
      if (originalPayment.reversedById) throw new Error("Giao dịch này đã được đảo bút toán trước đó");

      const reverseAmount = -originalPayment.amount; // mang giá trị âm
      const originalDelta = originalPayment.prepaidDelta ?? (originalPayment.invoiceId ? null : originalPayment.amount);

      // 2. Đảo ngược ảnh hưởng trên Hóa đơn nếu có liên kết
      if (originalPayment.invoiceId) {
        const invoice = await tx.invoice.findUnique({
          where: { id: originalPayment.invoiceId },
        });

        if (invoice) {
          // Tính toán lại số tiền đã thanh toán (giảm đi phần thanh toán gốc)
          const nextPaidAmount = invoice.paidAmount - (originalPayment.amount - (originalDelta ?? 0n));
          const finalPaidAmount = nextPaidAmount < 0n ? 0n : nextPaidAmount;
          
          await tx.invoice.update({
            where: { id: originalPayment.invoiceId },
            data: {
              paidAmount: finalPaidAmount,
              paidDate: finalPaidAmount >= invoice.amount ? invoice.paidDate : null,
            },
          });
        }
      }
      if (originalDelta !== null && originalDelta !== 0n) {
        // Nếu không có hóa đơn (thanh toán cọc/trả trước) -> trừ số dư trả trước của khách hàng
        await tx.customer.update({
          where: { id: originalPayment.customerId },
          data: {
            prepaidBalance: { decrement: originalDelta },
          },
        });
      }

      // 3. Tạo bản ghi đảo bút toán mới
      const reversalEntry = await tx.paymentLedger.create({
        data: {
          customerId: originalPayment.customerId,
          customerType: originalPayment.customerType,
          invoiceId: originalPayment.invoiceId,
          paidDate: new Date(),
          amount: reverseAmount,
          prepaidDelta: originalDelta === null ? null : -originalDelta,
          period: originalPayment.period,
          kind: PaymentLedgerKind.REVERSAL,
          paymentChannel: originalPayment.paymentChannel ?? null,
          note: `Bút toán đảo cho giao dịch ID ${originalPayment.id}. Lý do: ${reason}`,
          recordedById: recordedById || null,
          reversedById: originalPayment.id,
        },
      });

      // 4. Đánh dấu bản ghi gốc đã bị đảo
      await tx.paymentLedger.update({
        where: { id: originalPayment.id },
        data: {
          reversedById: reversalEntry.id,
        },
      });
      await tx.auditLog.create({ data: {
        userId: recordedById ?? null,
        action: "finance.payment.reversed",
        entityType: "PaymentLedger",
        entityId: reversalEntry.id,
        detail: JSON.stringify({ originalId: paymentId, reason, prepaidDelta: originalDelta === null ? null : String(-originalDelta) }),
      } });

      return {
        ...reversalEntry,
        amount: Number(reversalEntry.amount),
        prepaidDelta: reversalEntry.prepaidDelta === null ? null : Number(reversalEntry.prepaidDelta),
      };
    });
  } catch (error) {
    console.error("Error in reversePayment:", error);
    throw error;
  }
}

/**
 * Tự động sinh hóa đơn nháp từ các hợp đồng hiệu lực (ACTIVE) cho kỳ vận hành
 */
export type RecurringInvoiceRunDetail = {
  contractId: string;
  contractCode: string;
  customerName: string;
  reason?: string;
  invoiceId?: string;
};

export type GenerateRecurringInvoicesOptions = {
  actorUserId?: string | null;
  source?: "MANUAL" | "CRON";
  dryRun?: boolean;
};

export async function generateInvoicesFromContracts(
  period: string,
  options: GenerateRecurringInvoicesOptions = {},
) {
  try {
    parseInvoicePeriod(period);
    const activeContracts = await prisma.contract.findMany({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        customer: { deletedAt: null },
      },
      include: {
        customer: true,
        items: { select: { unit: true, newVatPercent: true } },
        children: {
          include: { items: { select: { unit: true, newVatPercent: true } } },
          where: {
            deletedAt: null,
            docType: "PHU_LUC",
            status: "ACTIVE",
          },
          orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }],
        },
      },
    });

    const created: RecurringInvoiceRunDetail[] = [];
    const skipped: RecurringInvoiceRunDetail[] = [];
    const failed: RecurringInvoiceRunDetail[] = [];

    for (const contract of activeContracts) {
      const detail = {
        contractId: contract.id,
        contractCode: contract.contractCode || "(Chưa có mã)",
        customerName: contract.customer.name,
      };
      const eligibility = evaluateRecurringInvoiceEligibility(contract, period);
      if (!eligibility.eligible) {
        skipped.push({ ...detail, reason: eligibility.reason });
        continue;
      }

      const generationKey = recurringInvoiceGenerationKey(contract.id, period);
      const existing = await prisma.invoice.findFirst({
        where: {
          OR: [
            { generationKey },
            { customerId: contract.customerId, contractId: contract.id, period, deletedAt: null },
          ],
        },
      });

      if (existing) {
        skipped.push({ ...detail, reason: existing.deletedAt ? "Chứng từ kỳ này đã được xóa; kiểm tra lịch sử trước khi tạo lại." : "Hợp đồng đã có hóa đơn trong kỳ này." });
        continue;
      }

      const pricing = resolveRecurringInvoicePricing(contract, period);
      if (!pricing.success) {
        skipped.push({ ...detail, reason: pricing.reason });
        continue;
      }

      if (options.dryRun) {
        created.push(detail);
        continue;
      }

      try {
        const invoice = await prisma.$transaction(async (tx) => {
          const createdInvoice = await tx.invoice.create({
            data: {
              customerId: contract.customerId,
              customerType: contract.customer.customerType,
              contractId: contract.id,
              number: `DRAFT-${randomUUID()}`,
              amount: pricing.gross,
              issueDate: null,
              dueDate: null,
              status: InvoiceStatus.DRAFT,
              period,
              vatPercent: pricing.vatPercent,
              generationKey,
              note: `Nháp theo hợp đồng ${contract.contractCode || ""}, kỳ ${period}. Cần kiểm tra ngày lập và hạn thanh toán trước khi xác nhận.`,
            },
            select: { id: true },
          });
          await tx.auditLog.create({ data: { userId: options.actorUserId ?? null, action: "finance.invoice.createDraft", entityType: "Invoice", entityId: createdInvoice.id, detail: JSON.stringify({ source: options.source ?? "CRON", contractId: contract.id, period }) } });
          return createdInvoice;
        });
        created.push({ ...detail, invoiceId: invoice.id });
      } catch (error) {
        // Unique generationKey bảo vệ khi cron và thao tác thủ công chạy đồng thời.
        const uniqueTarget = error instanceof Prisma.PrismaClientKnownRequestError ? error.meta?.target : null;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && Array.isArray(uniqueTarget) && uniqueTarget.includes("generationKey")) {
          skipped.push({ ...detail, reason: "Hóa đơn vừa được một tiến trình khác tạo cho cùng kỳ." });
          continue;
        }
        failed.push({
          ...detail,
          reason: error instanceof Error ? error.message : "Không thể tạo hóa đơn cho hợp đồng.",
        });
      }
    }

    const result = {
      success: true as const,
      count: created.length,
      scannedCount: activeContracts.length,
      skippedCount: skipped.length,
      failedCount: failed.length,
      created,
      skipped,
      failed,
    };

    if (!options.dryRun) {
      await audit({
        userId: options.actorUserId ?? null,
        action: "finance.recurringInvoices.generate",
        entityType: "RecurringInvoiceBatch",
        entityId: period,
        detail: JSON.stringify({
          period,
          source: options.source ?? "CRON",
          scannedCount: result.scannedCount,
          createdCount: result.count,
          skippedCount: result.skippedCount,
          failedCount: result.failedCount,
        }),
      });
    }

    return result;
  } catch (error) {
    console.error("Error in generateInvoicesFromContracts:", error);
    throw new Error("Không thể tự động sinh hóa đơn từ hợp đồng");
  }
}

/**
 * Quét các hóa đơn quá hạn (OVERDUE) và gửi cảnh báo nhắc nợ leo thang
 */
export async function scanAndSendDunningEscalations() {
  try {
    const today = new Date();
    
    // Tìm các hóa đơn chưa thanh toán xong và đã qua hạn thanh toán
    const overdueInvoices = await prisma.invoice.findMany({
      where: {
        ...invoiceStateWhere({ overdue: true }, today),
        deletedAt: null,
        customer: { deletedAt: null },
      },
      include: {
        customer: {
          select: { id: true, name: true, assigneeId: true, managerId: true },
        },
      },
    });

    const groups = new Map<string, typeof overdueInvoices>();
    for (const invoice of overdueInvoices) {
      const group = groups.get(invoice.customerId) ?? [];
      group.push(invoice);
      groups.set(invoice.customerId, group);
    }
    const day = new Date(invoiceDayStart(today).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    let alertCount = 0;
    for (const [customerId, invoices] of groups) {
      const customer = invoices[0].customer;
      const total = invoices.reduce((sum, invoice) => sum + invoiceRemainingAmount(invoice), 0n);
      for (const uid of new Set([customer.assigneeId, customer.managerId])) {
        if (!uid) continue;
        const link = await invoiceNotificationLink(uid, customerId);
        if (!link?.startsWith("/customers/")) continue;
        await notify(uid, {
          title: customer.name + " có hóa đơn quá hạn",
          body: `${invoices.length} hóa đơn · Còn nợ ${total.toLocaleString("vi-VN")} đ`,
          link, type: "INVOICE_OVERDUE", dedupeKey: `dunning:${customerId}:${day}:${uid}`,
        });
        alertCount++;
      }
    }
    return { success: true, count: alertCount };
  } catch (error) {
    console.error("Error in scanAndSendDunningEscalations:", error);
    throw new Error("Không thể quét nhắc nợ công nợ");
  }
}
