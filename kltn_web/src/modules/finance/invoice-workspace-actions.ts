"use server";

import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hasEffectivePermission, requirePermission } from "@/lib/rbac";
import { revalidatePath } from "next/cache";
import { invoiceBusinessDate } from "./invoice-workflow";
import { invoiceDraftInputSchema } from "./invoice-draft";
import { saveWorkspaceDraft } from "./invoice-draft-service";
import { confirmWorkspaceInvoice } from "./invoice-workflow-service";
import { notifyInvoicePublished } from "@/modules/notifications/business-events";
import { getInvoiceContractPricing } from "./invoice-contract-pricing";
import { invoiceZodFieldErrors } from "./invoice-field-errors";

async function requireFinanceActor(permission: "finance.view" | "finance.invoice") {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Chưa đăng nhập");
  const actor = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, name: true, email: true, role: true, active: true, deletedAt: true } });
  if (!actor?.active || actor.deletedAt) throw new Error("Tài khoản không còn hoạt động");
  await requirePermission(actor.id, actor.role, permission);
  return actor;
}

export async function getInvoiceWorkspaceAction(invoiceId?: unknown) {
  try {
    const actor = await requireFinanceActor("finance.view");
    const id = z.string().trim().min(1).max(100).optional().parse(invoiceId);
    const canWrite = await hasEffectivePermission(actor.id, "finance.invoice", actor.role);
    if (!id && !canWrite) throw new Error("Bạn không có quyền tạo hóa đơn");
    const [invoice, company, customers, canPay] = await Promise.all([
      id ? prisma.invoice.findFirst({
        where: { id, deletedAt: null, customer: { deletedAt: null } },
        select: {
          id: true, customerId: true, number: true, status: true, amount: true, paidAmount: true,
          issueDate: true, dueDate: true, period: true, vatPercent: true, isOpening: true, currency: true,
          note: true, referenceCode: true, contractId: true, createdAt: true,
          customer: { select: { id: true, name: true, taxCode: true, address: true } },
          contract: { select: { serviceType: true } },
          vatDemo: { select: { id: true, number: true, snapshot: true, createdById: true } },
        },
      }) : null,
      prisma.companyProfile.findFirst({ select: { name: true, address: true, phone: true } }),
      !id ? prisma.customer.findMany({ where: { deletedAt: null }, select: { id: true, name: true, taxCode: true, address: true }, orderBy: { name: "asc" } }) : [],
      hasEffectivePermission(actor.id, "finance.payment", actor.role),
    ]);
    if (id && !invoice) throw new Error("Không tìm thấy hóa đơn");
    const selectableCustomers = invoice?.status === "DRAFT" && canWrite
      ? await prisma.customer.findMany({ where: { deletedAt: null }, select: { id: true, name: true, taxCode: true, address: true }, orderBy: { name: "asc" } })
      : invoice ? [invoice.customer] : customers;
    const creation = invoice ? await prisma.auditLog.findFirst({ where: { entityType: "Invoice", entityId: invoice.id, action: "finance.invoice.createDraft" }, orderBy: { createdAt: "asc" }, select: { userId: true, detail: true } }) : null;
    const creatorId = creation?.userId;
    let automated = false;
    try { automated = Boolean(creation && !creatorId && JSON.parse(creation.detail || "{}").source === "CRON"); } catch { /* Older audit details may not be JSON. */ }
    const creator = creatorId ? await prisma.user.findUnique({ where: { id: creatorId }, select: { id: true, name: true, email: true } }) : automated ? { id: "system", name: "Hệ thống (sinh định kỳ)", email: "" } : null;
    return { success: true as const, data: {
      invoice: invoice ? { ...invoice, createdAt: invoice.createdAt?.toISOString() ?? null, amount: invoice.amount.toString(), paidAmount: invoice.paidAmount.toString(), issueDate: invoice.issueDate ? invoiceBusinessDate(invoice.issueDate) : "", dueDate: invoice.dueDate ? invoiceBusinessDate(invoice.dueDate) : "" } : null,
      actor: { id: actor.id, name: actor.name, email: actor.email }, creator: invoice ? creator : { id: actor.id, name: actor.name, email: actor.email },
      company, customers: selectableCustomers, canWrite, canPay, today: invoiceBusinessDate(new Date()),
    } };
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể tải hóa đơn" };
  }
}

export async function getInvoicePricingOptionsAction(customerId: unknown, period: unknown) {
  try {
    await requireFinanceActor("finance.invoice");
    const input = z.object({ customerId: z.string().trim().min(1, "Vui lòng chọn khách hàng.").max(100), period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Kỳ phí hiện chỉ hỗ trợ theo tháng. Vui lòng chọn tháng để kiểm tra hợp đồng.") }).parse({ customerId, period });
    const pricing = await getInvoiceContractPricing(input.customerId, input.period);
    return { success: true as const, data: pricing.options, blocked: pricing.blocked };
  } catch (error) { return { success: false as const, error: error instanceof z.ZodError ? error.issues[0]?.message ?? "Dữ liệu tra cứu hợp đồng không hợp lệ." : error instanceof Error ? error.message : "Không thể lấy giá dịch vụ" }; }
}

export async function saveWorkspaceDraftAction(raw: unknown) {
  try {
    const actor = await requireFinanceActor("finance.invoice");
    const input = invoiceDraftInputSchema.safeParse(raw);
    if (!input.success) return { success: false as const, error: input.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", fieldErrors: invoiceZodFieldErrors(input.error) };
    const data = await saveWorkspaceDraft(input.data, actor.id);
    revalidatePath("/finance");
    revalidatePath(`/finance/invoices/${data.invoiceId}`);
    return { success: true as const, data };
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể lưu hóa đơn nháp", fieldErrors: error instanceof z.ZodError ? invoiceZodFieldErrors(error) : undefined };
  }
}

export async function confirmWorkspaceInvoiceAction(raw: unknown) {
  try {
    const actor = await requireFinanceActor("finance.invoice");
    const input = invoiceDraftInputSchema.parse(raw);
    const data = await confirmWorkspaceInvoice(input, actor.id);
    if (!data.alreadyConfirmed) await notifyInvoicePublished(input.invoiceId, actor.id);
    revalidatePath("/finance");
    revalidatePath(`/finance/invoices/${input.invoiceId}`);
    revalidatePath("/customers");
    return { success: true as const, data };
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể xác nhận hóa đơn", fieldErrors: error instanceof z.ZodError ? invoiceZodFieldErrors(error) : undefined };
  }
}
