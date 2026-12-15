"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireMisaActor } from "./misa-access";
import { getMisaConfig } from "./misa-config";
import { checkMisaSetup, misaIssueView, prepareMisaInvoice, previewMisaDraft, previewMisaInvoice, publishMisaInvoice, syncMisaInvoice } from "./misa-service";
import { invoiceDraftInputSchema } from "./invoice-draft";
import { misaActiveDispatchWhere } from "./misa-outcome";
import { misaInvoiceDateSchema } from "./misa-invoice-date";

const idSchema = z.object({ invoiceId: z.string().trim().min(1).max(100) }).strict();
const contextSchema = idSchema.extend({ allowUnsaved: z.boolean().optional() }).strict();
const previewSchema = idSchema.extend({ draft: invoiceDraftInputSchema.optional(), date: misaInvoiceDateSchema.optional() }).strict().refine((value) => !value.draft || value.draft.invoiceId === value.invoiceId, { message: "Dữ liệu nháp không thuộc chứng từ đang xem." });
const prepareSchema = idSchema.extend({ date: misaInvoiceDateSchema }).strict();
const publishSchema = idSchema.extend({ refId: z.uuid(), payloadHash: z.string().regex(/^[a-f0-9]{64}$/), sandboxConfirmed: z.literal(true) }).strict();
function message(error: unknown) { return error instanceof z.ZodError ? error.issues[0]?.message ?? "Dữ liệu yêu cầu MISA không hợp lệ." : error instanceof Error ? error.message : "Không thể xử lý MISA."; }
function refresh(invoiceId: string) { revalidatePath(`/finance/invoices/${invoiceId}`); revalidatePath("/finance"); }

export async function getMisaInvoiceAction(raw: unknown) {
  try {
    const { invoiceId, allowUnsaved } = contextSchema.parse(raw);
    await requireMisaActor("finance.view");
    const invoice = await prisma.invoice.findFirst({ where: { id: invoiceId, deletedAt: null, customer: { deletedAt: null } }, select: { id: true } });
    if (!invoice) {
      if (!allowUnsaved) throw new Error("Không tìm thấy hóa đơn.");
      await requireMisaActor("finance.invoice");
    }
    const stored = await prisma.misaInvoiceIssue.findUnique({ where: { invoiceId } });
    const issue = misaIssueView(stored);
    const blocker = stored?.status === "QUEUED" ? await prisma.misaInvoiceIssue.findFirst({
      where: { accountKey: stored.accountKey, series: stored.series, ...misaActiveDispatchWhere() },
      orderBy: [{ attemptedAt: "asc" }, { id: "asc" }], select: { invoice: { select: { number: true } } },
    }) : null;
    const queueBlocker = blocker?.invoice.number ?? null;
    try {
      const config = getMisaConfig();
      return { success: true as const, data: { ready: true, series: config.series, reason: null, issue, queueBlocker } };
    } catch (error) { return { success: true as const, data: { ready: false, series: null, reason: message(error), issue, queueBlocker } }; }
  } catch (error) { return { success: false as const, error: message(error) }; }
}
export async function checkMisaSetupAction() {
  try {
    await requireMisaActor("finance.invoice");
    return { success: true as const, data: await checkMisaSetup() };
  } catch (error) { return { success: false as const, error: message(error) }; }
}
export async function previewMisaInvoiceAction(raw: unknown) {
  try {
    const { invoiceId, draft, date } = previewSchema.parse(raw);
    const actor = await requireMisaActor("finance.invoice");
    return { success: true as const, data: draft ? await previewMisaDraft(draft, actor.id, date) : await previewMisaInvoice(invoiceId, actor.id, date) };
  } catch (error) { return { success: false as const, error: message(error) }; }
}
export async function prepareMisaInvoiceAction(raw: unknown) {
  try {
    const { invoiceId, date } = prepareSchema.parse(raw);
    const actor = await requireMisaActor("finance.invoice");
    return { success: true as const, data: await prepareMisaInvoice(invoiceId, actor.id, date) };
  } catch (error) { return { success: false as const, error: message(error) }; }
}
export async function publishMisaInvoiceAction(raw: unknown) {
  try {
    const input = publishSchema.parse(raw);
    const actor = await requireMisaActor("finance.invoice");
    const data = await publishMisaInvoice(input.invoiceId, input.refId, input.payloadHash, actor.id);
    refresh(input.invoiceId);
    return { success: true as const, data };
  } catch (error) { return { success: false as const, error: message(error) }; }
}
export async function syncMisaInvoiceAction(raw: unknown) {
  try {
    const { invoiceId } = idSchema.parse(raw);
    const actor = await requireMisaActor("finance.invoice");
    const data = await syncMisaInvoice(invoiceId, actor.id);
    refresh(invoiceId);
    return { success: true as const, data };
  } catch (error) { return { success: false as const, error: message(error) }; }
}
