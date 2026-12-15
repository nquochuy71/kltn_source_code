import { z } from "zod";

export const financePeriodSchema = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, "Kỳ phải có định dạng yyyy-MM");

export function currentFinancePeriod(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit" }).formatToParts(now);
  return `${parts.find((part) => part.type === "year")!.value}-${parts.find((part) => part.type === "month")!.value}`;
}

export function financeMonthRange(period: string) {
  const valid = financePeriodSchema.parse(period);
  const [year, month] = valid.split("-").map(Number);
  const offset = 7 * 60 * 60 * 1000;
  return { gte: new Date(Date.UTC(year, month - 1, 1) - offset), lt: new Date(Date.UTC(year, month, 1) - offset) };
}

export function resolveFinancePeriod(value: unknown, now = new Date()) {
  const parsed = financePeriodSchema.safeParse(value);
  return parsed.success ? parsed.data : currentFinancePeriod(now);
}

type MoneyRow = { customerType: string | null; amount: bigint };
export function groupFinanceAmounts(rows: MoneyRow[]) {
  const result = { total: 0n, enterprise: 0n, household: 0n, review: 0n };
  for (const row of rows) {
    result.total += row.amount;
    if (row.customerType === "DOANH_NGHIEP") result.enterprise += row.amount;
    else if (row.customerType === "HO_KINH_DOANH") result.household += row.amount;
    else result.review += row.amount;
  }
  return result;
}

export function prepaidBalanceAtCutoff(
  currentBalance: bigint,
  laterPayments: Array<{ invoiceId: string | null; amount: bigint; prepaidDelta: bigint | null }>,
): bigint | null {
  let balance = currentBalance;
  for (const payment of laterPayments) {
    const delta = payment.prepaidDelta ?? (payment.invoiceId === null ? payment.amount : null);
    if (delta === null) return null;
    balance -= delta;
  }
  return balance;
}
