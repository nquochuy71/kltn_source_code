"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getActor } from "@/lib/actor";
import { toUserMessage } from "@/lib/errors";
import { requirePermission } from "@/lib/rbac";
import { revalidatePath } from "next/cache";
import { Role, InvoiceStatus, PaymentLedgerKind, PaymentChannel, CustomerType } from "@prisma/client";
import { z } from "zod";
import { financePeriodSchema } from "./report-period";
import { getFinanceMonthSummary } from "./report-service";
import { isoToVn } from "@/lib/date-vn";
import {
  getInvoices,
  getPaymentLedgers,
  createInvoice,
  recordPayment,
  reversePayment,
  generateInvoicesFromContracts,
  scanAndSendDunningEscalations,
  InvoiceFilters,
  PaymentLedgerFilters,
} from "./service";
import { getConfiguredAiProvider } from "@/modules/ai/provider";
import { getAiProviderSettings } from "@/modules/ai/settings";
import { createInvoicePaymentRequest } from "./bank-transfer-service";
import { createPublicPaymentUrl, paymentLinkOrigin } from "./public-payment-token";
import { buildInvoiceReminderEmail } from "./reminder-email";
import { outstandingInvoiceWhere } from "./invoice-query";
import { invoiceOverdueDays, isInvoiceOverdue } from "./invoice-status";

const invoiceFiltersSchema = z.object({
  customerId: z.string().trim().min(1).optional(),
  status: z.enum(["DRAFT", "POSTED"]).optional(),
  paymentStatus: z.enum(["UNPAID", "PARTIAL", "PAID"]).optional(),
  overdue: z.boolean().optional(),
  period: financePeriodSchema.optional(),
  customerType: z.enum(["DOANH_NGHIEP", "HO_KINH_DOANH", "REVIEW"]).optional(),
  search: z.string().trim().max(200).optional(),
  page: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(100).optional(),
}).strict();

// Check if user is Finance / CEO / Accountant
async function checkAuth() {
  const session = await auth();
  if (!session?.user) {
    throw new Error("Chưa đăng nhập");
  }
  const userRole = session.user.role as Role;
  if (userRole !== Role.CEO && userRole !== Role.FINANCE && userRole !== Role.ACCOUNTANT) {
    throw new Error("Không có quyền thực hiện thao tác này");
  }
  return session.user;
}

async function checkFinanceViewAccess() {
  const actor = await getActor();
  if (!actor) throw new Error("Chưa đăng nhập");
  await requirePermission(actor.userId, actor.role, "finance.view");
  return actor;
}

async function checkFinanceWriteAccess(permission: "finance.invoice" | "finance.payment") {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Chưa đăng nhập");
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true, active: true, deletedAt: true } });
  if (!user?.active || user.deletedAt) throw new Error("Tài khoản không còn hoạt động");
  await requirePermission(user.id, user.role, permission);
  return user;
}

export async function getFinanceMonthSummaryAction(rawPeriod: unknown) {
  try {
    const period = financePeriodSchema.safeParse(rawPeriod);
    if (!period.success) return { success: false as const, error: "Kỳ tài chính không hợp lệ." };
    await checkFinanceViewAccess();
    return { success: true as const, data: await getFinanceMonthSummary(period.data) };
  } catch (error) {
    return { success: false as const, error: toUserMessage(error) };
  }
}

/**
 * Server Action lấy danh sách hóa đơn phải thu
 */
export async function getInvoicesAction(filters?: InvoiceFilters) {
  try {
    await checkFinanceViewAccess();
    const data = await getInvoices(invoiceFiltersSchema.parse(filters ?? {}));
    return { success: true, data };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi lấy danh sách hóa đơn";
    return { success: false, error: errMsg };
  }
}

/**
 * Server Action lấy nhật ký thu tiền
 */
export async function getPaymentsAction(filters?: PaymentLedgerFilters) {
  try {
    await checkFinanceViewAccess();
    const parsed = paymentLedgerFiltersSchema.safeParse(filters ?? {});
    if (!parsed.success) {
      return { success: false as const, error: parsed.error.issues[0]?.message || "Bộ lọc không hợp lệ" };
    }
    const data = await getPaymentLedgers(parsed.data);
    return { success: true, data };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi lấy nhật ký thu tiền";
    return { success: false, error: errMsg };
  }
}

// Zod schemas for validation
const paymentLedgerFiltersSchema = z.object({
  customerId: z.string().trim().min(1).optional(),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Kỳ phải có định dạng yyyy-MM").optional(),
  paidMonth: financePeriodSchema.optional(),
  kind: z.nativeEnum(PaymentLedgerKind).optional(),
  customerType: z.union([z.nativeEnum(CustomerType), z.literal("REVIEW")]).optional(),
  search: z.string().trim().max(100, "Từ khóa tìm kiếm tối đa 100 ký tự").optional(),
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
}).strict();

const createInvoiceSchema = z.object({
  customerId: z.string().min(1, "Vui lòng chọn khách hàng"),
  contractId: z.string().optional(),
  number: z.string().optional(),
  amount: z.coerce.number().int("Số tiền VND phải là số nguyên").min(1, "Số tiền phải lớn hơn 0").max(Number.MAX_SAFE_INTEGER),
  issueDate: z.string().refine((value) => Boolean(isoToVn(value)), "Ngày lập không hợp lệ"),
  dueDate: z.string().refine((value) => !value || Boolean(isoToVn(value)), "Hạn thanh toán không hợp lệ").optional(),
  period: z.string().refine((value) => !value || /^\d{4}-(0[1-9]|1[0-2])$/.test(value), "Kỳ phí không hợp lệ").optional(),
  vatPercent: z.coerce.number().refine((value) => [0, 5, 8, 10].includes(value), "Thuế suất không hợp lệ").optional(),
  note: z.string().optional(),
  isOpening: z.boolean().optional(),
  referenceCode: z.string().optional(),
});

/**
 * Server Action tạo hóa đơn phải thu thủ công
 */
export async function createInvoiceAction(rawData: unknown) {
  try {
    const actor = await checkFinanceWriteAccess("finance.invoice");
    const parsed = createInvoiceSchema.safeParse(rawData);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
    }

    const val = parsed.data;
    const invoice = await createInvoice({
      customerId: val.customerId,
      contractId: val.contractId || undefined,
      number: val.number || undefined,
      amount: val.amount,
      issueDate: new Date(val.issueDate),
      dueDate: val.dueDate ? new Date(val.dueDate) : undefined,
      period: val.period || undefined,
      vatPercent: val.vatPercent,
      note: val.note || undefined,
      isOpening: val.isOpening || undefined,
      referenceCode: val.referenceCode || undefined,
      actorUserId: actor.id,
    });

    revalidatePath("/finance");
    return { success: true, message: invoice.isOpening ? "Đã ghi nhận số dư đầu kỳ" : "Đã lưu hóa đơn nháp, chưa ghi nhận công nợ", data: invoice };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi tạo hóa đơn";
    return { success: false, error: errMsg };
  }
}

const recordPaymentSchema = z.object({
  customerId: z.string().min(1, "Vui lòng chọn khách hàng"),
  invoiceId: z.string().optional(),
  amount: z.coerce.number().int("Số tiền VND phải là số nguyên").min(1, "Số tiền phải lớn hơn 0").max(Number.MAX_SAFE_INTEGER),
  paidDate: z.string().min(1, "Vui lòng nhập ngày thanh toán"),
  period: z.string().min(1, "Vui lòng chọn kỳ"),
  kind: z.enum([PaymentLedgerKind.PAYMENT, PaymentLedgerKind.PREPAID]),
  paymentChannel: z.nativeEnum(PaymentChannel, { error: "Vui lòng chọn phương thức thực thu" }),
  note: z.string().optional(),
});

/**
 * Server Action ghi nhận thu tiền thủ công
 */
export async function recordPaymentAction(rawData: unknown) {
  try {
    const user = await checkFinanceWriteAccess("finance.payment");
    const parsed = recordPaymentSchema.safeParse(rawData);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
    }

    const val = parsed.data;
    const payment = await recordPayment({
      customerId: val.customerId,
      invoiceId: val.invoiceId || undefined,
      amount: val.amount,
      paidDate: new Date(val.paidDate),
      period: val.period,
      kind: val.invoiceId ? PaymentLedgerKind.PAYMENT : PaymentLedgerKind.PREPAID,
      paymentChannel: val.paymentChannel,
      note: val.note || undefined,
      recordedById: user.id,
    });

    revalidatePath("/finance");
    revalidatePath("/customers");
    return { success: true, message: "Ghi nhận thu tiền thành công", data: payment };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi ghi nhận thu tiền";
    return { success: false, error: errMsg };
  }
}

/**
 * Server Action hoàn tác / đảo bút toán
 */
export async function reversePaymentAction(paymentId: string, reason: string) {
  try {
    const user = await checkFinanceWriteAccess("finance.payment");
    if (!reason || reason.trim().length < 5) {
      return { success: false, error: "Vui lòng nhập lý do hoàn tác tối thiểu 5 ký tự" };
    }

    const reversal = await reversePayment(paymentId, reason, user.id);
    
    revalidatePath("/finance");
    revalidatePath("/customers");
    return { success: true, message: "Đã thực hiện bút toán đảo hoàn tác thành công", data: reversal };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi đảo bút toán";
    return { success: false, error: errMsg };
  }
}

/**
 * Server Action kích hoạt sinh hóa đơn tự động định kỳ từ hợp đồng
 */
const recurringInvoicePeriodSchema = z.string()
  .regex(/^\d{4}-\d{2}$/, "Kỳ không hợp lệ. Định dạng chuẩn YYYY-MM")
  .refine((value) => {
    const month = Number(value.slice(5, 7));
    return month >= 1 && month <= 12;
  }, "Tháng phải nằm trong khoảng từ 01 đến 12");

export async function generateInvoicesAction(period: string) {
  try {
    const actor = await checkFinanceWriteAccess("finance.invoice");
    const parsed = recurringInvoicePeriodSchema.safeParse(period);
    if (!parsed.success) {
      return { success: false as const, error: parsed.error.issues[0]?.message || "Kỳ hóa đơn không hợp lệ" };
    }

    const result = await generateInvoicesFromContracts(parsed.data, {
      actorUserId: actor.id,
      source: "MANUAL",
    });
    revalidatePath("/finance");
    return {
      success: true as const,
      message: `Đã tạo ${result.count} bản nháp, bỏ qua ${result.skippedCount} hợp đồng, lỗi ${result.failedCount}.`,
      data: result,
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi sinh hóa đơn";
    return { success: false as const, error: errMsg };
  }
}

/**
 * Server Action kích hoạt quét công nợ quá hạn nhắc nợ
 */
export async function triggerDunningAction() {
  try {
    await checkAuth();
    const result = await scanAndSendDunningEscalations();
    revalidatePath("/finance");
    return { success: true, message: `Quét nhắc nợ hoàn tất. Đã gửi ${result.count} cảnh báo mới.` };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi quét công nợ";
    return { success: false, error: errMsg };
  }
}

/**
 * Helper lấy danh sách khách hàng phục vụ dropdown
 */
export async function getCustomersListAction() {
  try {
    await checkAuth();
    const customers = await prisma.customer.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, taxCode: true },
      orderBy: { name: "asc" },
    });
    return { success: true, data: customers };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi lấy danh sách khách hàng";
    return { success: false, error: errMsg, data: [] };
  }
}

/**
 * Helper lấy danh sách các hóa đơn chưa thanh toán của một khách hàng
 */
export async function getCustomerUnpaidInvoicesAction(customerId: string) {
  try {
    await checkAuth();
    const invoices = await prisma.invoice.findMany({
      where: {
        customerId,
        ...outstandingInvoiceWhere(),
        deletedAt: null,
      },
      select: { id: true, number: true, amount: true, paidAmount: true, period: true },
      orderBy: { issueDate: "asc" },
    });

    const serialized = invoices.map((inv) => ({
      ...inv,
      amount: Number(inv.amount),
      paidAmount: Number(inv.paidAmount),
      remaining: Number(inv.amount - inv.paidAmount),
    }));

    return { success: true, data: serialized };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi lấy hóa đơn chưa thanh toán";
    return { success: false, error: errMsg, data: [] };
  }
}

/**
 * Server Action dùng AI (kèm fallback template chuẩn) soạn thảo văn bản
 * đối soát và nhắc nợ phí dịch vụ gửi cho khách hàng.
 */
export async function generateInvoiceReminderDraftAction(invoiceId: string) {
  try {
    const user = await checkAuth();
    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId, deletedAt: null },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            taxCode: true,
            contacts: {
              where: { deletedAt: null },
              select: { id: true, name: true, email: true, isPrimary: true },
            },
          },
        },
        contract: { select: { id: true, contractCode: true } },
      },
    });

    if (!invoice) {
      return { success: false, error: "Không tìm thấy hóa đơn cần nhắc nợ." };
    }

    const remaining = Number(invoice.amount - invoice.paidAmount);
    if (remaining <= 0) {
      return { success: false, error: "Hóa đơn này đã được thanh toán đầy đủ." };
    }

    const today = new Date();
    const dueDate = invoice.dueDate ? new Date(invoice.dueDate) : null;
    if (invoice.status === "DRAFT") return { success: false, error: "Hóa đơn nháp chưa có công nợ để nhắc phí." };
    const isOverdue = isInvoiceOverdue(invoice, today);
    const daysOverdue = invoiceOverdueDays(invoice, today);

    const formattedRemaining = new Intl.NumberFormat("vi-VN").format(remaining) + " ₫";
    const formattedDueDate = dueDate ? dueDate.toLocaleDateString("vi-VN") : "chưa xác định";

    const primaryContact = invoice.customer.contacts?.find((c) => c.isPrimary && c.email)
      || invoice.customer.contacts?.find((c) => c.email);
    const recipientEmail = primaryContact?.email || "";

    let draftMessage = "";
    let providerName = "Mẫu chuẩn ERP";
    let modelName = "Template";

    // 1. Thử gọi AI Provider nếu đã được kích hoạt trong hệ thống
    try {
      const settings = await getAiProviderSettings();
      const provider = await getConfiguredAiProvider(settings.activeProvider);
      if (provider) {
        const promptContext = {
          customerName: invoice.customer.name,
          invoiceNumber: invoice.number || "Chưa có số",
          period: invoice.period || "Dịch vụ kế toán",
          remainingAmount: formattedRemaining,
          dueDate: formattedDueDate,
          isOverdue,
          daysOverdue,
        };

        const result = await provider.generate({
          systemPrompt: [
            "Bạn là trợ lý kế toán chuyên nghiệp của công ty dịch vụ kế toán thuế Việt Nam.",
            "Nhiệm vụ: Soạn tin nhắn đối soát công nợ và đôn đốc thanh toán phí dịch vụ gửi cho khách hàng.",
            "Quy tắc:",
            "1. Viết bằng tiếng Việt có dấu, văn phong lịch sự, trang trọng, chuyên nghiệp và tích cực.",
            "2. Nêu rõ: Tên khách hàng, Mã hóa đơn/Kỳ dịch vụ, Số tiền còn nợ, Hạn thanh toán và số ngày quá hạn (nếu có).",
            "3. Nêu rõ lý do thanh toán: để đảm bảo tiến độ kê khai thuế và duy trì dịch vụ liên tục không bị gián đoạn.",
            "4. Đề nghị khách hàng phản hồi nếu đã chuyển khoản hoặc cần đối soát lại chi tiết chứng từ.",
            "5. Độ dài từ 2 đến 4 câu; không dùng markdown rườm rà, trả về văn bản tin nhắn thuần túy sẵn sàng copy gửi Zalo hoặc Email.",
          ].join(" "),
          message: `Hãy soạn tin nhắn nhắc phí dịch vụ cho khách hàng dựa trên thông tin sau:\n${JSON.stringify(promptContext, null, 2)}`,
          domain: "finance",
          intent: "DATA_QUERY",
          allowedDomainLabels: ["Tài chính & Công nợ"],
        });

        if (result.text && result.text.trim()) {
          draftMessage = result.text.trim();
          providerName = provider.name;
          modelName = provider.model;
        }
      }
    } catch (aiErr) {
      console.warn("[generateInvoiceReminderDraftAction] AI provider error, using fallback template:", aiErr);
    }

    // 2. Mẫu chuẩn dự phòng đảm bảo luôn có kết quả ngay cả khi chưa bật AI
    if (!draftMessage) {
      if (isOverdue) {
        draftMessage = `Kính gửi Quý công ty ${invoice.customer.name},\n\nBộ phận kế toán xin gửi thông báo đối soát phí dịch vụ kế toán thuế ${invoice.period ? `kỳ ${invoice.period}` : ""}. Hiện tại hóa đơn ${invoice.number || ""} còn dư nợ ${formattedRemaining} (đã quá hạn thanh toán ${daysOverdue} ngày từ ngày ${formattedDueDate}).\n\nKính đề nghị Quý công ty sắp xếp thanh toán sớm để đảm bảo tiến độ kê khai thuế và duy trì dịch vụ được thông suốt. Nếu Quý công ty đã thanh toán, vui lòng phản hồi lại ủy nhiệm chi giúp em nhé ạ. Em xin chân thành cảm ơn!`;
      } else {
        draftMessage = `Kính gửi Quý công ty ${invoice.customer.name},\n\nBộ phận kế toán xin gửi thông báo phí dịch vụ kế toán thuế ${invoice.period ? `kỳ ${invoice.period}` : ""}. Hóa đơn ${invoice.number || ""} có số tiền cần thanh toán là ${formattedRemaining}, hạn thanh toán là ngày ${formattedDueDate}.\n\nQuý công ty vui lòng sắp xếp thanh toán đúng hạn giúp bên em. Nếu cần hỗ trợ thêm thông tin hoặc đối soát chứng từ, xin vui lòng liên hệ lại em nhé ạ. Em cảm ơn Quý công ty!`;
      }
    }

    // 3. Ghi nhận Audit Log
    try {
      await prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "ai.finance.dunning_draft_generated",
          entityType: "Invoice",
          entityId: invoice.id,
          detail: `Soạn nhắc nợ cho khách ${invoice.customer.name}; provider: ${providerName}; số tiền: ${formattedRemaining}`,
        },
      });
    } catch {
      // Bỏ qua lỗi audit log nếu có
    }

    return {
      success: true,
      data: {
        message: draftMessage,
        provider: providerName,
        model: modelName,
        customerName: invoice.customer.name,
        invoiceNumber: invoice.number || "—",
        period: invoice.period || "—",
        remainingAmount: formattedRemaining,
        dueDate: formattedDueDate,
        isOverdue,
        daysOverdue,
        recipientEmail,
      },
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi tạo bản nháp nhắc nợ";
    return { success: false, error: errMsg };
  }
}

/**
 * Server Action gửi email nhắc nợ trực tiếp tới khách hàng
 */
export async function sendInvoiceReminderEmailAction(input: {
  invoiceId: string;
  toEmail: string;
  subject?: string;
  message: string;
}) {
  try {
    const user = await checkFinanceWriteAccess("finance.payment");
    const parsed = z.object({
      invoiceId: z.string().trim().min(1).max(128), toEmail: z.string().trim().email("Địa chỉ email người nhận không hợp lệ.").max(254),
      subject: z.string().trim().min(1).max(200).optional(), message: z.string().trim().min(1).max(10000),
    }).strict().safeParse(input);
    if (!parsed.success) return { success: false, error: "Kiểm tra lại hóa đơn, email và nội dung nhắc nợ (tối đa 10.000 ký tự)." };
    const { toEmail, message, invoiceId, subject } = parsed.data;

    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId, deletedAt: null },
      include: { customer: { select: { id: true, name: true } } },
    });

    if (!invoice) {
      return { success: false, error: "Không tìm thấy hóa đơn." };
    }

    if (invoice.status === InvoiceStatus.DRAFT || invoice.isOpening) {
      return { success: false, error: "Chỉ gửi liên kết thanh toán cho hóa đơn bán dịch vụ đã xác nhận." };
    }
    if (invoice.paidAmount >= invoice.amount) {
      return { success: false, error: "Hóa đơn đã thanh toán đủ. Vui lòng tải lại danh sách trước khi nhắc nợ." };
    }
    paymentLinkOrigin();
    // Only this authenticated operation creates/reuses a correlation request. Public GETs never do.
    const request = await createInvoicePaymentRequest(invoice.id, user.id);
    const paymentUrl = createPublicPaymentUrl(request.id);
    const body = buildInvoiceReminderEmail({ message, customerName: invoice.customer.name, period: invoice.period, remaining: BigInt(request.amount), paymentUrl });

    const emailSubject = subject?.trim() || `[Đối soát công nợ] Phí dịch vụ kế toán thuế - ${invoice.customer.name}`;

    const { sendTransactionalEmail } = await import("@/lib/email/resend");
    const res = await sendTransactionalEmail({
      to: toEmail.trim(),
      subject: emailSubject,
      ...body,
    });

    if (!res.sent) {
      return { success: false, error: res.reason || "Không thể gửi email qua gateway. Vui lòng kiểm tra lại Cấu hình gửi mail." };
    }

    try {
      await prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "finance.invoice.reminder_email_sent",
          entityType: "Invoice",
          entityId: invoice.id,
          detail: `Gửi email nhắc nợ thành công tới ${toEmail} cho hóa đơn ${invoice.number || invoice.id}`,
        },
      });
    } catch {
      // ignore
    }

    return { success: true, message: `Đã gửi email nhắc phí thành công đến ${toEmail}!` };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Lỗi khi gửi email nhắc nợ";
    return { success: false, error: errMsg };
  }
}
