import { describe, expect, it } from "vitest";
import { contractTotals } from "../totals";

describe("contract quote totals", () => {
  it("applies the quotation discount before VAT", () => {
    expect(contractTotals(60000000n, 10, 5)).toEqual({ subtotal: 60000000n, discountAmount: 3000000n,
      netFee: 57000000n, vatFee: 5700000n, grossFee: 62700000n });
  });
  it("rounds whole VND consistently with the quote and preserves the accounting equality", () => {
    const totals = contractTotals(700n, 10, 5);
    expect(totals).toMatchObject({ netFee: 665n, vatFee: 67n, grossFee: 732n });
    expect(totals.netFee + totals.vatFee).toBe(totals.grossFee);
  });
  it.each([-1, 101, NaN, Infinity])("rejects invalid discount %s", (rate) => {
    expect(() => contractTotals(100n, 10, rate)).toThrow();
  });
});
