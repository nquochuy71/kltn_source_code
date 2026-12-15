"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hasEffectivePermission, requirePermission } from "@/lib/rbac";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSePayTestConfig } from "./bank-transfer-config";
import { invoiceTransferInputSchema, reconcileBankTransferInputSchema } from "./bank-transfer-schema";
import {
  createInvoicePaymentRequest, getInvoiceTransferStatus, listBankTransfers, reconcileBankTransfer,
} from "./bank-transfer-service";

async function requireFinanceActor(permission: "finance.view" | "finance.payment") {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Chưa đăng nhập");
  const actor = await prisma.user.findUnique({
    where: { id: session.user.id }, select: { id: true, role: true, active: true, deletedAt: true },
  });
  if (!actor?.active || actor.deletedAt) throw new Error("Tài khoản không còn hoạt động");
  await requirePermission(actor.id, actor.role, permission);
  return actor;
}

function errorMessage(error: unknown) {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? "Dữ liệu không hợp lệ";
  return error instanceof Error ? error.message : "Không thể xử lý chuyển khoản";
}

export async function getBankTransferSetupAction() {
  try {
    const actor = await requireFinanceActor("finance.view");
    const canReconcile = await hasEffectivePermission(actor.id, "finance.payment", actor.role);
    try {
      const config = getSePayTestConfig();
      return { success: true as const, data: {
        ready: true, environment: "TEST" as const, bankName: config.bankName,
        accountNumber: config.accountNumber, holderName: config.holderName, canReconcile,
      } };
    } catch (error) {
      return { success: true as const, data: { ready: false, environment: "TEST" as const, reason: errorMessage(error), canReconcile } };
    }
  } catch (error) { return { success: false as const, error: errorMessage(error) }; }
}

export async function createInvoicePaymentRequestAction(raw: unknown) {
  try {
    const input = invoiceTransferInputSchema.parse(raw);
    const actor = await requireFinanceActor("finance.payment");
    const data = await createInvoicePaymentRequest(input.invoiceId, actor.id);
    return { success: true as const, data };
  } catch (error) { return { success: false as const, error: errorMessage(error) }; }
}

export async function getInvoiceTransferStatusAction(raw: unknown) {
  try {
    const input = invoiceTransferInputSchema.parse(raw);
    await requireFinanceActor("finance.view");
    const data = await getInvoiceTransferStatus(input.invoiceId);
    return { success: true as const, data };
  } catch (error) { return { success: false as const, error: errorMessage(error) }; }
}

export async function getBankTransfersAction() {
  try {
    await requireFinanceActor("finance.view");
    const data = await listBankTransfers();
    return { success: true as const, data };
  } catch (error) { return { success: false as const, error: errorMessage(error) }; }
}

export async function reconcileBankTransferAction(raw: unknown) {
  try {
    const input = reconcileBankTransferInputSchema.parse(raw);
    const actor = await requireFinanceActor("finance.payment");
    const data = await reconcileBankTransfer(input, actor.id);
    revalidatePath("/finance");
    revalidatePath(`/finance/invoices/${input.invoiceId}`);
    revalidatePath("/customers");
    return { success: true as const, data };
  } catch (error) { return { success: false as const, error: errorMessage(error) }; }
}
