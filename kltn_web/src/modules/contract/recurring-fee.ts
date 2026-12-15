const monthsByUnit: Readonly<Record<string, number>> = { Tháng: 1, Quý: 3, Năm: 12 };
const monthsByCycle: Readonly<Record<string, number>> = { THANG: 1, QUY: 3, NAM: 12 };

export function suggestedRecurringFee(
  items: ReadonlyArray<{ unit?: string | null; unitPrice: string | number | bigint }>,
  cycle?: string | null,
): bigint | null {
  const months = cycle ? monthsByCycle[cycle] : undefined;
  if (!months || !items.length) return null;

  let annualFee = 0n;
  for (const item of items) {
    const unitMonths = item.unit ? monthsByUnit[item.unit] : undefined;
    const price = String(item.unitPrice);
    if (!unitMonths || !/^\d+$/.test(price)) return null;
    annualFee += BigInt(price) * BigInt(12 / unitMonths);
  }

  const fee = (annualFee * BigInt(months) + 6n) / 12n;
  return fee > 0n && fee <= 900_000_000_000_000n ? fee : null;
}
