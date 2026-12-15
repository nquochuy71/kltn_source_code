export function calculateQuoteTotals(subtotal: number, discountPercent: number, vatPercent: number) {
  const discountAmount = (subtotal * discountPercent) / 100;
  const afterDiscount = subtotal - discountAmount;
  const vatAmount = (afterDiscount * vatPercent) / 100;
  return { discountAmount, afterDiscount, vatAmount, grandTotal: Math.round(afterDiscount + vatAmount) };
}
