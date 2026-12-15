"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { banks } from "@/lib/finance/vietqr";

async function getBankAccountAdmin() {
  const session = await auth();
  if (!session?.user.id) return null;
  return prisma.user.findFirst({
    where: { id: session.user.id, role: "CEO", active: true, deletedAt: null },
    select: { id: true },
  });
}

export async function listManagedBankAccounts() {
  if (!await getBankAccountAdmin()) return null;
  return prisma.bankAccount.findMany({ orderBy: [{ isDefault: "desc" }, { order: "asc" }, { name: "asc" }] });
}

const accountSchema = z.object({
  name: z.string().trim().min(1).max(100),
  accountType: z.enum(["COMPANY", "PERSONAL"]),
  bankBin: z.string().refine((bin) => banks.some(([code]) => code === bin)),
  bankBranch: z.string().trim().max(150),
  accountNumber: z.string().trim().regex(/^\d{4,20}$/),
  accountHolder: z.string().trim().min(1).max(120)
    .transform((value) => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "D").toUpperCase()),
  active: z.boolean(),
  isDefault: z.boolean(),
});

const mutationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("save"), id: z.string().cuid().optional(), data: accountSchema }),
  z.object({ type: z.enum(["delete", "default"]), id: z.string().cuid() }),
]);

export async function mutateBankAccount(input: unknown) {
  const admin = await getBankAccountAdmin();
  if (!admin) return { error: "Bạn không có quyền quản lý tài khoản ngân hàng." };
  const parsed = mutationSchema.safeParse(input);
  if (!parsed.success) return { error: "Thông tin tài khoản không hợp lệ. Số tài khoản cần từ 4 đến 20 chữ số." };
  const request = parsed.data;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(815015)) AS lock`;
      let preferredId: string | undefined;
      let account;
      const snapshot = { id: true, bankName: true, accountType: true, accountNumber: true, active: true, isDefault: true } as const;
      if (request.type === "save") {
        const bankName = banks.find(([bin]) => bin === request.data.bankBin)![1];
        const { isDefault, ...fields } = request.data;
        const data = { ...fields, bankName, bankBranch: fields.bankBranch || null };
        account = request.id
          ? await tx.bankAccount.update({ where: { id: request.id }, data, select: snapshot })
          : await tx.bankAccount.create({ data, select: snapshot });
        if (isDefault && account.active) preferredId = account.id;
      } else if (request.type === "delete") {
        account = await tx.bankAccount.delete({ where: { id: request.id }, select: snapshot });
      } else {
        account = await tx.bankAccount.findFirstOrThrow({ where: { id: request.id, active: true }, select: snapshot });
        preferredId = account.id;
      }
      const nextDefault = preferredId ?? (await tx.bankAccount.findFirst({
        where: { active: true },
        orderBy: [{ isDefault: "desc" }, { order: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      }))?.id;
      await tx.bankAccount.updateMany({
        where: { isDefault: true, ...(nextDefault ? { id: { not: nextDefault } } : {}) },
        data: { isDefault: false },
      });
      if (nextDefault) await tx.bankAccount.updateMany({ where: { id: nextDefault, isDefault: false }, data: { isDefault: true } });
      await audit({
        userId: admin.id, action: "bankAccount." + request.type, entityType: "BankAccount", entityId: account.id,
        detail: { meta: {
          bankName: account.bankName, accountType: account.accountType, active: account.active,
          isDefault: request.type === "delete" ? account.isDefault : nextDefault === account.id,
          accountNumberMasked: "••••" + (account.accountNumber.length > 4 ? account.accountNumber.slice(-4) : ""),
        } },
      }, tx);
    });
    revalidatePath("/settings/company");
    return { success: true };
  } catch {
    return { error: "Không lưu được tài khoản. Kiểm tra tài khoản trùng hoặc tải lại danh sách." };
  }
}
