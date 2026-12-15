import { describe, expect, it } from "vitest";
import {
  evaluateRecurringInvoiceEligibility,
  parseInvoicePeriod,
  recurringInvoiceGenerationKey,
  resolveRecurringInvoicePricing,
  type RecurringPricingContract,
  type RecurringInvoiceContract,
} from "../recurring-invoice";

const activeMonthlyContract: RecurringInvoiceContract = {
  status: "ACTIVE",
  contractType: "DINH_KY",
  docType: "HOP_DONG",
  billingCycle: "THANG",
  effectiveAt: new Date("2026-01-01T00:00:00+07:00"),
  serviceStartAt: new Date("2026-01-01T00:00:00+07:00"),
  expireAt: new Date("2026-12-31T23:59:59+07:00"),
  serviceEndAt: null,
  terminationDate: null,
};

describe("recurring invoice eligibility", () => {
  it("accepts an active monthly main contract within its effective term", () => {
    expect(evaluateRecurringInvoiceEligibility(activeMonthlyContract, "2026-09")).toEqual({
      eligible: true,
      cycle: "THANG",
    });
  });

  it("rejects one-off contracts and addenda", () => {
    expect(
      evaluateRecurringInvoiceEligibility({ ...activeMonthlyContract, contractType: "VU_VIEC" }, "2026-09"),
    ).toMatchObject({ eligible: false });
    expect(
      evaluateRecurringInvoiceEligibility({ ...activeMonthlyContract, docType: "PHU_LUC" }, "2026-09"),
    ).toMatchObject({ eligible: false });
  });

  it("rejects periods before the start or after the earliest ending date", () => {
    expect(evaluateRecurringInvoiceEligibility(activeMonthlyContract, "2025-12")).toMatchObject({ eligible: false });
    expect(
      evaluateRecurringInvoiceEligibility(
        { ...activeMonthlyContract, terminationDate: new Date("2026-06-15T00:00:00+07:00") },
        "2026-07",
      ),
    ).toMatchObject({ eligible: false });
  });

  it("anchors quarterly and yearly billing to the contract start month", () => {
    const quarterly = { ...activeMonthlyContract, billingCycle: "QUY" };
    expect(evaluateRecurringInvoiceEligibility(quarterly, "2026-04")).toMatchObject({ eligible: true });
    expect(evaluateRecurringInvoiceEligibility(quarterly, "2026-05")).toMatchObject({ eligible: false });

    const yearly = { ...activeMonthlyContract, billingCycle: "NAM", expireAt: new Date("2028-12-31T23:59:59+07:00") };
    expect(evaluateRecurringInvoiceEligibility(yearly, "2027-01")).toMatchObject({ eligible: true });
    expect(evaluateRecurringInvoiceEligibility(yearly, "2027-02")).toMatchObject({ eligible: false });
  });

  it("rejects unsupported cycles and missing effective dates", () => {
    expect(
      evaluateRecurringInvoiceEligibility({ ...activeMonthlyContract, billingCycle: "VU_VIEC" }, "2026-09"),
    ).toMatchObject({ eligible: false });
    expect(
      evaluateRecurringInvoiceEligibility(
        { ...activeMonthlyContract, effectiveAt: null, serviceStartAt: null },
        "2026-09",
      ),
    ).toMatchObject({ eligible: false });
  });
});

describe("recurring invoice period and idempotency key", () => {
  it("validates the business period", () => {
    expect(parseInvoicePeriod("2026-09")).toMatchObject({ year: 2026, month: 9 });
    expect(() => parseInvoicePeriod("2026-13")).toThrow();
    expect(() => parseInvoicePeriod("09/2026")).toThrow();
  });

  it("creates a stable key for one contract and period", () => {
    expect(recurringInvoiceGenerationKey("contract-1", "2026-09")).toBe("RECURRING:contract-1:2026-09");
  });

});

describe("explicit recurring prices", () => {
  const contract: RecurringPricingContract = { ...activeMonthlyContract, recurringNetFee: 3_000_000n, vatPercent: 10, currency: "VND", children: [] };
  const addendum = { recurringNetFee: 4_000_000n, vatPercent: 8, effectiveAt: new Date("2026-08-01T00:00:00+07:00"), signedAt: null, expireAt: null, serviceEndAt: null, terminationDate: null, accumulateToParent: false };

  it("uses ONE configured cycle fee and computes VAT rather than reusing the total", () => {
    expect(resolveRecurringInvoicePricing(contract, "2026-09")).toEqual({ success: true, net: 3_000_000n, vat: 300_000n, gross: 3_300_000n, vatPercent: 10 });
    expect(resolveRecurringInvoicePricing({ ...contract, billingCycle: "QUY" }, "2026-10")).toMatchObject({ success: true, gross: 3_300_000n });
    expect(resolveRecurringInvoicePricing({ ...contract, billingCycle: "NAM" }, "2026-01")).toMatchObject({ success: true, gross: 3_300_000n });
    expect(resolveRecurringInvoicePricing({ ...contract, recurringNetFee: null }, "2026-09")).toMatchObject({ success: false });
    expect(resolveRecurringInvoicePricing({ ...contract, vatPercent: 0 }, "2026-09")).toMatchObject({ success: true, vat: 0n });
  });
  it("requires manual billing for one-off items or mixed VAT on the applicable pricing table", () => {
    expect(resolveRecurringInvoicePricing({ ...contract, items: [{ unit: "Gói" }] }, "2026-09"))
      .toMatchObject({ success: false });
    expect(resolveRecurringInvoicePricing({
      ...contract, children: [{ ...addendum, items: [{ unit: "Tháng", newVatPercent: 10 }] }],
    }, "2026-09")).toMatchObject({ success: false });
  });

  it("rejects incomplete periods instead of inventing a proration rule", () => {
    expect(resolveRecurringInvoicePricing({ ...contract, effectiveAt: new Date("2026-09-15") }, "2026-09")).toMatchObject({ success: false });
    expect(resolveRecurringInvoicePricing({ ...contract, serviceStartAt: new Date("2026-09-15") }, "2026-09")).toMatchObject({ success: false });
    expect(resolveRecurringInvoicePricing({ ...contract, terminationDate: new Date("2026-09-15") }, "2026-09")).toMatchObject({ success: false });
    expect(resolveRecurringInvoicePricing({ ...contract, billingCycle: "QUY", expireAt: new Date("2026-11-30") }, "2026-10")).toMatchObject({ success: false });
  });
  it("uses the applicable addendum, but never guesses a price from its total", () => {
    expect(resolveRecurringInvoicePricing({ ...contract, children: [addendum] }, "2026-09")).toMatchObject({ success: true, net: 4_000_000n, vatPercent: 8 });
    expect(resolveRecurringInvoicePricing({ ...contract, children: [{ ...addendum, recurringNetFee: null }] }, "2026-09")).toMatchObject({ success: false });
    expect(resolveRecurringInvoicePricing({ ...contract, children: [{ ...addendum, effectiveAt: new Date("2027-01-01") }] }, "2026-09")).toMatchObject({ success: true, net: 3_000_000n });
  });
  it("requires manual review of mid-cycle, mixed VAT, ambiguous, or undated addenda", () => {
    for (const children of [
      [{ ...addendum, effectiveAt: new Date("2026-09-15") }],
      [{ ...addendum, accumulateToParent: true }],
      [{ ...addendum, effectiveAt: null }],
      [addendum, { ...addendum, recurringNetFee: 5_000_000n }],
      [{ ...addendum, billingCycle: "QUY" }],
    ]) expect(resolveRecurringInvoicePricing({ ...contract, children }, "2026-09")).toMatchObject({ success: false });
  });
  it("adds supplemental cycle fees to the replaced base exactly once", () => {
    const extra = { ...addendum, accumulateToParent: true, recurringNetFee: 500_000n };
    expect(resolveRecurringInvoicePricing({ ...contract, children: [addendum, extra, { ...extra, recurringNetFee: 100_000n }] }, "2026-09"))
      .toEqual({ success: true, net: 4_600_000n, vat: 368_000n, gross: 4_968_000n, vatPercent: 8 });
    expect(resolveRecurringInvoicePricing({ ...contract, children: [{ ...extra, vatPercent: 10 }] }, "2026-09"))
      .toMatchObject({ success: true, net: 3_500_000n });
  });
  it("ignores drafts, deleted, expired and future supplemental services", () => {
    const extra = { ...addendum, accumulateToParent: true, vatPercent: 10 };
    expect(resolveRecurringInvoicePricing({ ...contract, children: [
      { ...extra, status: "DRAFT" }, { ...extra, deletedAt: new Date() },
      { ...extra, expireAt: new Date("2026-08-31") }, { ...extra, effectiveAt: new Date("2027-01-01") },
    ] }, "2026-09")).toMatchObject({ success: true, net: 3_000_000n });
  });
  it("rejects supplemental fees without a complete compatible configuration", () => {
    for (const patch of [{ recurringNetFee: null }, { billingCycle: "QUY" }, { currency: "USD" }, { effectiveAt: new Date("2026-09-15") }, { contractType: "VU_VIEC" }]) {
      expect(resolveRecurringInvoicePricing({ ...contract, children: [{ ...addendum, vatPercent: 10, accumulateToParent: true, ...patch }] }, "2026-09")).toMatchObject({ success: false });
    }
  });
  it("rejects unsupported currency, invalid VAT and out-of-range cycle fees", () => {
    for (const patch of [{ currency: "USD" }, { vatPercent: 12 }, { recurringNetFee: 0n }, { recurringNetFee: 999_999_999_999_999n }]) {
      expect(resolveRecurringInvoicePricing({ ...contract, ...patch }, "2026-09")).toMatchObject({ success: false });
    }
  });
});
