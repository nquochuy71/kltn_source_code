import { z } from "zod";

function vietnamTransactionDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}+07:00`);
  if (!Number.isFinite(date.getTime())) return null;
  // JavaScript can normalize invalid calendar dates; compare each source component instead.
  const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  if (local.getUTCFullYear() !== Number(year) || local.getUTCMonth() + 1 !== Number(month)
    || local.getUTCDate() !== Number(day) || local.getUTCHours() !== Number(hour)
    || local.getUTCMinutes() !== Number(minute) || local.getUTCSeconds() !== Number(second)) return null;
  return date;
}

const transactionDate = z.string().max(19).transform((value, context) => {
  const date = vietnamTransactionDate(value);
  if (!date) {
    context.addIssue({ code: "custom", message: "Ngày giao dịch phải hợp lệ theo yyyy-MM-dd HH:mm:ss (giờ Việt Nam)." });
    return z.NEVER;
  }
  return date;
});

export const sePayTransferSchema = z.object({
  id: z.union([z.number().int().positive().max(Number.MAX_SAFE_INTEGER), z.string().regex(/^[1-9]\d{0,19}$/)])
    .transform((value) => String(value)),
  gateway: z.string().trim().min(1).max(100),
  transactionDate,
  accountNumber: z.string().trim().min(1).max(100),
  transferType: z.enum(["in", "out"]),
  transferAmount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).transform((value) => BigInt(value)),
  code: z.string().trim().max(100).nullable().optional().transform((value) => value || null),
  content: z.string().max(2_000),
  referenceCode: z.string().trim().max(200).nullable().optional().transform((value) => value || null),
});

export type SePayTransfer = z.infer<typeof sePayTransferSchema>;

// Only an exact, unambiguous correlation code. Never guess an invoice from amount/name.
export function extractSePayPaymentCode(code: string | null | undefined, content: string): string | null {
  const normalized = content.toUpperCase();
  const tokens = new Set(Array.from(normalized.matchAll(/(?:^|[^A-Z0-9])(KL[A-F0-9]{16})(?![A-Z0-9])/g), (match) => match[1]));
  const explicit = code?.trim().toUpperCase();
  if (explicit) {
    if (!/^KL[A-F0-9]{16}$/.test(explicit)) return null;
    tokens.add(explicit);
  }
  return tokens.size === 1 ? [...tokens][0] : null;
}

export const invoiceTransferInputSchema = z.object({ invoiceId: z.string().trim().min(1).max(100) }).strict();
export const reconcileBankTransferInputSchema = z.object({
  transferId: z.string().trim().min(1).max(100),
  invoiceId: z.string().trim().min(1, "Vui lòng chọn hóa đơn.").max(100),
  note: z.string().trim().min(5, "Ghi rõ lý do đối soát (ít nhất 5 ký tự).").max(1_000),
}).strict();
