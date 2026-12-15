"use server";

import { getQuoteTaxPeriod } from "./lib/quote-tax-period-db";
import { ValidationError } from "@/lib/errors";
import { assertQuoteServiceConflicts, QuoteServiceWarning } from "./lib/quote-service-conflicts";
import { requireLeadAccess } from "./access";
import { audit } from "@/lib/audit";
import { sameLeadItems } from "./lib/lead-item-snapshot";
import { exportQuoteDocx, qrOptions, transferSchema, type QuoteDocxResult } from "./quote-render";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";

import QRCode from "qrcode";
import { generateVietQrEmvPayload } from "@/lib/finance/vietqr";
import { calculateQuoteTotals } from "@/lib/sales/quote-totals";
import { currentQuoteNumber } from "./quote-export-options";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { isQuoteLocked, lockedQuoteMessage } from "./lib/quote-policy";

const quoteSaveSchema = z.object({
  confirmedServiceWarning: z.string().optional(),
  items: z.array(z.object({
    id: z.string().min(1).max(191).optional(),
    serviceCatalogId: z.string().min(1).optional(),
    serviceName: z.string().trim().min(1).max(240),
    billingType: z.string().min(1).max(40),
    quantity: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    unitPrice: z.number().int().nonnegative().max(999_999_999_999),
    note: z.string().max(4000).optional(),
    scopeIncluded: z.string().optional(),
    scopeExcluded: z.string().optional(),
    applicablePeriod: z.string().optional(),
    documentVolume: z.string().optional(),
    status: z.enum(["ACTIVE", "REMOVED"]).optional(),
    cancelReason: z.string().max(4000).nullish(),
  })).min(1).max(100),
  vatPercent: z.number().min(0).max(100),
  discountPercent: z.number().min(0).max(100),
  paymentTerms: z.string().max(4000),
});

class QuoteLockedError extends ValidationError {}

export type QuoteItemPayload = {
  id?: string;
  serviceCatalogId?: string;
  serviceName: string;
  billingType: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  note?: string;
  scopeIncluded?: string;
  scopeExcluded?: string;
  applicablePeriod?: string;
  documentVolume?: string;
  status?: string;
  cancelReason?: string | null;
};

export async function getLeadForQuoteAction(leadId: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.quote", leadId);


  try {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId, deletedAt: null },
      include: {
        items: true,
        assignee: { select: { name: true, email: true } },
      },
    });

    if (!lead) {
      return { success: false, error: "Không tìm thấy cơ hội bán hàng" };
    }

    return {
      success: true,
      data: {
        ...lead,
        value: Number(lead.value),
        vatPercent: Number(lead.vatPercent ?? 10),
        discountPercent: lead.discountPercent ? Number(lead.discountPercent) : 0,
        paymentTerms: lead.paymentTerms || "",
        items: lead.items.filter((item) => !isQuoteLocked(lead.status) || item.status !== "REMOVED").map((it) => ({
          ...it,
          unitPrice: Number(it.unitPrice),
          amount: Number(it.amount),
          billingType: it.billingType || "ONEOFF",
          scopeIncluded: it.scopeIncluded || "",
          scopeExcluded: it.scopeExcluded || "",
          applicablePeriod: it.applicablePeriod || "",
          documentVolume: it.documentVolume || "",
        })),
      },
    };
  } catch (error) {
    console.error("Error fetching lead for quote:", error);
    return { success: false, error: "Lỗi hệ thống khi tải cơ hội" };
  }
}

export async function saveQuoteAction(
  leadId: string,
  payload: {
    confirmedServiceWarning?: string;
    items: QuoteItemPayload[];
    vatPercent: number;
    discountPercent: number;
    paymentTerms: string;
    grandTotal: number;
  }
) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.quote", leadId);

  const parsed = quoteSaveSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const messages: Record<string, string> = {
      items: "Báo giá cần từ 1 đến 100 dòng dịch vụ.", serviceName: "Nhập tên dịch vụ từ 1 đến 240 ký tự.",
      quantity: "Số lượng phải là số nguyên dương.", unitPrice: "Đơn giá phải là số nguyên từ 0 đến 999.999.999.999 đồng.",
      vatPercent: "VAT phải từ 0 đến 100%.", discountPercent: "Chiết khấu phải từ 0 đến 100%.",
      paymentTerms: "Điều khoản thanh toán tối đa 4.000 ký tự.", note: "Ghi chú tối đa 4.000 ký tự.",
    };
    const row = typeof issue.path[1] === "number" ? `Dòng ${issue.path[1] + 1}: ` : "";
    return { success: false, error: row + (messages[String(issue.path.at(-1))] ?? "Thông tin dịch vụ không hợp lệ. Hãy kiểm tra lại dòng báo giá.") };
  }
  const quote = parsed.data;

  try {
    const actorId = session.user.id;
    const items = quote.items.map((it) => ({
      leadId,
      serviceCatalogId: it.serviceCatalogId || null,
      serviceName: it.serviceName,
      quantity: it.quantity,
      unitPrice: BigInt(it.unitPrice),
      amount: BigInt(it.unitPrice) * BigInt(it.quantity),
      note: it.note || "",
      billingType: it.billingType || "ONEOFF",
      scopeIncluded: it.scopeIncluded || null,
      scopeExcluded: it.scopeExcluded || null,
      applicablePeriod: it.applicablePeriod || null,
      documentVolume: it.documentVolume || null,
      status: it.status ?? "ACTIVE",
      cancelReason: it.status === "REMOVED" ? it.cancelReason?.trim() || null : null,
      cancelledAt: null as Date | null,
      cancelledById: null as string | null,
    }));
    const activeItems = items.filter((item) => item.status !== "REMOVED");
    if (!activeItems.length) return { success: false, error: "Báo giá cần ít nhất một dòng dịch vụ có hiệu lực." };
    const subtotal = activeItems.reduce((sum, item) => sum + item.amount, 0n);
    if (!Number.isSafeInteger(Number(subtotal))) {
      return { success: false, error: "Tổng tiền, VAT hoặc chiết khấu không hợp lệ." };
    }
    const { grandTotal: total } = calculateQuoteTotals(Number(subtotal), quote.discountPercent, quote.vatPercent);
    if (!Number.isSafeInteger(total)) return { success: false, error: "Tổng tiền báo giá vượt giới hạn." };
    const grandTotal = BigInt(total);
    await prisma.$transaction(async (tx) => {
      const previous = await tx.lead.findUniqueOrThrow({
        where: { id: leadId, deletedAt: null }, include: { items: true },
      });
      if (isQuoteLocked(previous.status)) throw new QuoteLockedError(lockedQuoteMessage);
      for (const [index, item] of items.entries()) {
        if (item.status !== "REMOVED") continue;
        const existing = previous.items.find((row) => row.id === quote.items[index].id)
          ?? previous.items.find((row) => row.status === "REMOVED" && row.serviceName === item.serviceName
            && row.serviceCatalogId === item.serviceCatalogId);
        if (!item.cancelReason && existing?.status !== "REMOVED") {
          throw new ValidationError("Nhập lý do loại bỏ dịch vụ khỏi báo giá.");
        }
        item.cancelledAt = existing?.status === "REMOVED" ? existing.cancelledAt : new Date();
        item.cancelledById = existing?.status === "REMOVED" ? existing.cancelledById : actorId;
      }
      const itemsChanged = !sameLeadItems(previous.items, items);
      const paymentTermsChanged = (previous.paymentTerms ?? "") !== quote.paymentTerms;
      if (!itemsChanged && !paymentTermsChanged
        && previous.value === grandTotal && previous.vatPercent === quote.vatPercent
        && previous.discountPercent === quote.discountPercent) return;
      if (itemsChanged) {
        await assertQuoteServiceConflicts(tx, previous.linkedCustomerId, items, leadId, quote.confirmedServiceWarning);
        await tx.leadItem.deleteMany({ where: { leadId } });
        await tx.leadItem.createMany({ data: items });
      }
      const taxPeriod = await getQuoteTaxPeriod(tx, items);
      await tx.lead.update({
        where: { id: leadId, status: previous.status, updatedAt: previous.updatedAt },
        data: {
          value: grandTotal, vatPercent: quote.vatPercent, discountPercent: quote.discountPercent,
          paymentTerms: quote.paymentTerms,
          taxPeriod: taxPeriod ?? undefined,
          firstTaxPeriod: taxPeriod === "KHONG_AP_DUNG" ? null : undefined,
        },
      });
      await audit({
        action: "sales.quote.save", userId: actorId, entityType: "Lead", entityId: leadId,
        detail: { meta: {
          itemsCount: items.length, subtotal: subtotal.toString(), grandTotal: grandTotal.toString(),
          vatPercent: quote.vatPercent, discountPercent: quote.discountPercent, paymentTermsChanged,
          status: previous.status,
        } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/sales");
    revalidatePath(`/sales/${leadId}`);
    return { success: true, message: "Lưu báo giá thành công!" };
  } catch (error) {
    if (error instanceof QuoteLockedError) return { success: false, error: error.userMessage, code: "QUOTE_LOCKED" as const };
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2025"].includes(error.code)) {
      return { success: false, error: "Cơ hội vừa được thay đổi hoặc không còn tồn tại. Hãy tải lại báo giá trước khi lưu; các thay đổi của lần lưu này chưa được ghi nhận.", code: "QUOTE_CONFLICT" as const };
    }
    if (error instanceof QuoteServiceWarning) return { success: false, error: error.message, serviceWarning: error.message };
    if (error instanceof ValidationError) return { success: false, error: error.userMessage };
    console.error("Error saving quote:", error);
    return { success: false, error: "Lỗi hệ thống khi lưu báo giá" };
  }
}



export async function getQuoteExportContextAction(leadId: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Chưa đăng nhập");
  await requireLeadAccess(session.user.id, session.user.role, "sales.quote", leadId);
  const [lead, accounts] = await Promise.all([
    prisma.lead.findUniqueOrThrow({
      where: { id: leadId, deletedAt: null },
      select: { status: true, companyName: true, contactName: true, contactPhone: true, contactEmail: true,
        items: { where: { status: { not: "REMOVED" } } }, vatPercent: true, discountPercent: true,
        paymentTerms: true, linkedCustomer: { select: { fileCode: true } } },
    }),
    prisma.bankAccount.findMany({
    where: { active: true },
    orderBy: [{ isDefault: "desc" }, { order: "asc" }, { name: "asc" }],
    select: { id: true, name: true, bankName: true, bankBranch: true, accountNumber: true, accountHolder: true, isDefault: true, updatedAt: true },
    }),
  ]);
  const { items, vatPercent, discountPercent, ...leadInfo } = lead;
  const savedQuote = isQuoteLocked(lead.status) ? {
    items: items.map((item) => ({
      serviceCatalogId: item.serviceCatalogId ?? undefined, serviceName: item.serviceName,
      billingType: item.billingType ?? "ONEOFF", quantity: item.quantity,
      unitPrice: Number(item.unitPrice), amount: Number(item.amount), note: item.note ?? "",
      scopeIncluded: item.scopeIncluded ?? "", scopeExcluded: item.scopeExcluded ?? "",
      applicablePeriod: item.applicablePeriod ?? "", documentVolume: item.documentVolume ?? "",
    })),
    vatPercent: vatPercent ?? 10, discountPercent: discountPercent ?? 0,
    paymentTerms: lead.paymentTerms ?? "",
    grandTotal: calculateQuoteTotals(items.reduce((sum, item) => sum + Number(item.amount), 0), discountPercent ?? 0, vatPercent ?? 10).grandTotal,
  } : null;
  return { lead: { ...leadInfo, id: leadId }, savedQuote, accounts, quoteNumber: currentQuoteNumber(lead.linkedCustomer?.fileCode) };
}

export async function previewQuoteQrAction(leadId: string, input: unknown) {
  const session = await auth();
  if (!session?.user) return null;
  await requireLeadAccess(session.user.id, session.user.role, "sales.quote", leadId);
  const parsed = transferSchema.safeParse(input);
  if (!parsed.success || !parsed.data.bankId) return null;
  const bank = await prisma.bankAccount.findFirst({ where: { id: parsed.data.bankId, active: true } });
  if (!bank || bank.updatedAt.toISOString() !== parsed.data.bankVersion) return null;
  return QRCode.toDataURL(generateVietQrEmvPayload({ ...bank, ...parsed.data }), qrOptions);
}

export async function exportQuoteDocxAction(leadId: string, input?: unknown): Promise<QuoteDocxResult> {
  const session = await auth();
  if (!session?.user) return { success: false, error: "Chưa đăng nhập" };
  return exportQuoteDocx(session.user, leadId, input);
}
