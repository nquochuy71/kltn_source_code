import { calculateQuoteTotals } from "@/lib/sales/quote-totals";
import { ValidationError } from "@/lib/errors";

// Use the same rounding as quotations; store whole VND and keep net + VAT = gross.
export function contractTotals(subtotal: bigint, vatPercent: number, discountPercent = 0) {
  if (!Number.isSafeInteger(Number(subtotal)) || subtotal < 0n
    || [vatPercent, discountPercent].some((rate) => !Number.isFinite(rate) || rate < 0 || rate > 100)) {
    throw new ValidationError("Tổng tiền, VAT hoặc chiết khấu hợp đồng không hợp lệ.");
  }
  const totals = calculateQuoteTotals(Number(subtotal), discountPercent, vatPercent);
  if (!Number.isSafeInteger(totals.grandTotal)) throw new ValidationError("Tổng tiền hợp đồng vượt giới hạn hỗ trợ.");
  const netFee = BigInt(Math.round(totals.afterDiscount));
  const grossFee = BigInt(totals.grandTotal);
  return { subtotal, discountAmount: subtotal - netFee, netFee, vatFee: grossFee - netFee, grossFee };
}
