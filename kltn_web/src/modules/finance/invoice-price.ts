import { z } from "zod";

export function addInvoiceVat(net: bigint, rate: number) {
  if (net < 0n || ![0, 5, 8, 10].includes(rate)) throw new Error("Giá hoặc thuế suất không hợp lệ");
  const vat = (net * BigInt(rate) + 50n) / 100n;
  return { net, vat, gross: net + vat };
}

export const invoiceNetAmountSchema = z.string().regex(/^\d+$/, "Đơn giá phải là số nguyên VND").refine((value) => /^\d+$/.test(value) && BigInt(value) > 0n && BigInt(value) <= 999_999_999_999_999n, "Đơn giá phải lớn hơn 0 và nằm trong phạm vi hỗ trợ");

export function consistentInvoicePrice(value: { amount: string; netAmount?: string; vatPercent: number }) {
  if (value.netAmount === undefined) return true; // Existing invoices retain their historical gross amount.
  return /^\d+$/.test(value.netAmount) && /^\d+$/.test(value.amount) && [0, 5, 8, 10].includes(value.vatPercent) && addInvoiceVat(BigInt(value.netAmount), value.vatPercent).gross === BigInt(value.amount);
}
