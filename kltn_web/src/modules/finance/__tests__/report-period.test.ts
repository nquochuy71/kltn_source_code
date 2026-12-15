import { describe, expect, it } from "vitest";
import { currentFinancePeriod, financeMonthRange, groupFinanceAmounts, prepaidBalanceAtCutoff, resolveFinancePeriod } from "../report-period";

describe("shared finance reporting month", () => {
  it("uses Vietnam month when UTC is still in the previous month", () => {
    expect(currentFinancePeriod(new Date("2026-09-30T18:00:00Z"))).toBe("2026-10");
  });
  it("uses half-open Vietnam boundaries including the entire last day", () => {
    const range = financeMonthRange("2026-09");
    expect(range.gte.toISOString()).toBe("2026-08-31T17:00:00.000Z");
    expect(range.lt.toISOString()).toBe("2026-09-30T17:00:00.000Z");
  });
  it("handles December rollover and leap February", () => {
    expect(financeMonthRange("2026-12").lt.toISOString()).toBe("2026-12-31T17:00:00.000Z");
    expect(financeMonthRange("2024-02").lt.toISOString()).toBe("2024-02-29T17:00:00.000Z");
  });
  it.each(["2026-13", "2026-00", "9/2026", "0000-09", [], undefined])("validates invalid URL value %s", (value) => {
    expect(resolveFinancePeriod(value, new Date("2026-10-08T00:00:00Z"))).toBe("2026-10");
  });
  it("keeps a valid historical period", () => expect(resolveFinancePeriod("2026-09")).toBe("2026-09"));
  it("keeps reversal negatives and missing customer types in totals", () => {
    expect(groupFinanceAmounts([
      { amount: 3_000_000n, customerType: "DOANH_NGHIEP" },
      { amount: -1_000_000n, customerType: "DOANH_NGHIEP" },
      { amount: 500_000n, customerType: "HO_KINH_DOANH" },
      { amount: 100_000n, customerType: null },
    ])).toEqual({ total: 2_600_000n, enterprise: 2_000_000n, household: 500_000n, review: 100_000n });
  });
  it("recovers September balance including money brought forward from August", () => {
    expect(prepaidBalanceAtCutoff(3_500_000n, [{ invoiceId: null, amount: 1_000_000n, prepaidDelta: 1_000_000n }])).toBe(2_500_000n);
  });
  it("undoes later reversals without ignoring the original receipt", () => {
    expect(prepaidBalanceAtCutoff(2_000_000n, [{ invoiceId: null, amount: -1_000_000n, prepaidDelta: -1_000_000n }])).toBe(3_000_000n);
  });
  it("counts only the excess of an invoice payment as a prepaid movement", () => {
    expect(prepaidBalanceAtCutoff(2_500_000n, [{ invoiceId: "invoice", amount: 5_500_000n, prepaidDelta: 500_000n }])).toBe(2_000_000n);
  });
  it("supports legacy unallocated receipts, but does not fabricate old invoice allocations", () => {
    expect(prepaidBalanceAtCutoff(2_000_000n, [{ invoiceId: null, amount: 500_000n, prepaidDelta: null }])).toBe(1_500_000n);
    expect(prepaidBalanceAtCutoff(2_000_000n, [{ invoiceId: "invoice", amount: 500_000n, prepaidDelta: null }])).toBeNull();
  });
  it("does not subtract receipts before cutoff because callers supply only later movements", () => expect(prepaidBalanceAtCutoff(2_500_000n, [])).toBe(2_500_000n));
});
