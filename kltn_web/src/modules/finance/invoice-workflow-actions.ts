"use server";

import { auth } from "@/lib/auth";
import { notifyInvoicePublished } from "@/modules/notifications/business-events";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { revalidatePath } from "next/cache";
import { saveInvoiceDocument, resetInvoiceInputSchema, resetInvoiceToDraft } from "./invoice-workflow-service";
import { invoiceDocumentInputSchema } from "./invoice-workflow";
import { ZodError } from "zod";
import { invoiceZodFieldErrors } from "./invoice-field-errors";

async function writeInvoice(raw: unknown, confirm: boolean) {
  try {
    const session = await auth();
    if (!session?.user?.id) throw new Error("Chưa đăng nhập");
    const actor = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true, active: true, deletedAt: true } });
    if (!actor?.active || actor.deletedAt) throw new Error("Tài khoản không còn hoạt động");
    await requirePermission(actor.id, actor.role, "finance.invoice");
    const input = invoiceDocumentInputSchema.safeParse(raw);
    if (!input.success) return { success: false as const, error: input.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", fieldErrors: invoiceZodFieldErrors(input.error) };
    const data = await saveInvoiceDocument(input.data, actor.id, confirm);
    if (confirm && !data.alreadyConfirmed) await notifyInvoicePublished(input.data.invoiceId, actor.id);
    revalidatePath("/finance");
    revalidatePath("/customers");
    return { success: true as const, data };
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể lưu hóa đơn", fieldErrors: error instanceof ZodError ? invoiceZodFieldErrors(error) : undefined };
  }
}

export async function saveInvoiceDraftAction(raw: unknown) { return writeInvoice(raw, false); }
export async function confirmInvoiceAction(raw: unknown) { return writeInvoice(raw, true); }

export async function resetInvoiceToDraftAction(raw: unknown) {
  try {
    const input = resetInvoiceInputSchema.parse(raw);
    const session = await auth();
    if (!session?.user?.id) throw new Error("Chưa đăng nhập");
    const actor = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true, active: true, deletedAt: true } });
    if (!actor?.active || actor.deletedAt) throw new Error("Tài khoản không còn hoạt động");
    await requirePermission(actor.id, actor.role, "finance.invoice");
    const data = await resetInvoiceToDraft(input, actor.id);
    revalidatePath("/finance");
    revalidatePath(`/finance/invoices/${data.invoiceId}`);
    revalidatePath("/customers");
    return { success: true as const, data };
  } catch (error) { return { success: false as const, error: error instanceof Error ? error.message : "Không thể đặt lại hóa đơn thành nháp" }; }
}
