import { describe, expect, it } from "vitest";
import { extractSePayPaymentCode, sePayTransferSchema } from "../bank-transfer-schema";

const paymentCode = "KL0123456789ABCDEF";
const anotherCode = "KLFEDCBA9876543210";
const payload = {
  id: 12345,
  gateway: "MBBank",
  transactionDate: "2026-10-14 10:30:00",
  accountNumber: "0123456789",
  subAccount: null,
  code: paymentCode,
  content: `Thanh toan ${paymentCode}`,
  transferType: "in",
  transferAmount: 6_000_000,
  referenceCode: "SBTEST12345",
  description: "Giao dich mo phong",
  accumulated: 0,
};

describe("SePay transfer payload validation", () => {
  it("preserves exact VND amounts, normalizes the provider ID and converts Vietnam time to UTC", () => {
    const result = sePayTransferSchema.parse(payload);
    expect(result.id).toBe("12345");
    expect(result.transferAmount).toBe(6_000_000n);
    expect(result.transactionDate.toISOString()).toBe("2026-10-14T03:30:00.000Z");
    expect(result.accountNumber).toBe("0123456789");
  });

  it.each([4_000_000, 10_000_000, 12_000_000, Number.MAX_SAFE_INTEGER])(
    "does not truncate an exact integer amount of %s VND",
    (amount) => {
      expect(sePayTransferSchema.parse({ ...payload, transferAmount: amount }).transferAmount).toBe(BigInt(amount));
    },
  );

  it("keeps a large provider ID supplied as a digit string without numeric rounding", () => {
    const id = "9007199254740993123";
    expect(sePayTransferSchema.parse({ ...payload, id }).id).toBe(id);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, "6000000", null])(
    "rejects a non-positive, fractional, unsafe or non-numeric JSON amount: %s",
    (transferAmount) => {
      expect(sePayTransferSchema.safeParse({ ...payload, transferAmount }).success).toBe(false);
    },
  );

  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "", "-1", "1.5", "SB123", null])(
    "rejects invalid provider IDs: %s",
    (id) => {
      expect(sePayTransferSchema.safeParse({ ...payload, id }).success).toBe(false);
    },
  );

  it.each([
    "2026-02-29 10:30:00",
    "2026-04-31 10:30:00",
    "2026-00-14 10:30:00",
    "2026-13-14 10:30:00",
    "2026-10-00 10:30:00",
    "2026-10-14 24:00:00",
    "2026-10-14 10:60:00",
    "2026-10-14 10:30:60",
    "2026-10-14T10:30:00Z",
    "14/10/2026 10:30:00",
    "not-a-date",
  ])("rejects impossible or ambiguous transaction dates: %s", (transactionDate) => {
    expect(sePayTransferSchema.safeParse({ ...payload, transactionDate }).success).toBe(false);
  });

  it("accepts a real leap day and correctly crosses the UTC calendar boundary", () => {
    expect(sePayTransferSchema.parse({ ...payload, transactionDate: "2028-02-29 00:05:00" }).transactionDate.toISOString())
      .toBe("2028-02-28T17:05:00.000Z");
    expect(sePayTransferSchema.parse({ ...payload, transactionDate: "2026-01-01 00:00:00" }).transactionDate.toISOString())
      .toBe("2025-12-31T17:00:00.000Z");
  });

  it("accepts outgoing events for the service to ignore, but not invented transfer types", () => {
    expect(sePayTransferSchema.parse({ ...payload, transferType: "out" }).transferType).toBe("out");
    expect(sePayTransferSchema.safeParse({ ...payload, transferType: "refund" }).success).toBe(false);
  });

  it.each(["id", "gateway", "transactionDate", "accountNumber", "content", "transferType", "transferAmount"])(
    "requires the essential provider field %s",
    (field) => {
      const incomplete: Record<string, unknown> = { ...payload };
      delete incomplete[field];
      expect(sePayTransferSchema.safeParse(incomplete).success).toBe(false);
    },
  );
});

describe("strict SePay payment-code matching", () => {
  it("matches an exact issued code and recovers it from the content if SePay did not extract one", () => {
    expect(extractSePayPaymentCode(paymentCode, payload.content)).toBe(paymentCode);
    expect(extractSePayPaymentCode(null, `Thanh toan: ${paymentCode}.`)).toBe(paymentCode);
    expect(extractSePayPaymentCode("", payload.content)).toBe(paymentCode);
  });

  it("does not treat repetition of the same token as two different destinations", () => {
    expect(extractSePayPaymentCode(paymentCode, `${paymentCode} ${paymentCode}`)).toBe(paymentCode);
  });

  it("returns no match when code and content disagree or the content names two distinct codes", () => {
    expect(extractSePayPaymentCode(paymentCode, `Thanh toan ${anotherCode}`)).toBeNull();
    expect(extractSePayPaymentCode(null, `${paymentCode} ${anotherCode}`)).toBeNull();
    expect(extractSePayPaymentCode(paymentCode, `${paymentCode} ${anotherCode}`)).toBeNull();
  });

  it.each([
    "INV-2026-000001",
    "KL0123456789ABCDE",
    "KL0123456789ABCDEF0",
    "KL0123456789ABCDEG",
    "XKL0123456789ABCDEF",
    "KL0123456789ABCDEFZ",
  ])("never guesses a code from an invoice number or a partial token: %s", (content) => {
    expect(extractSePayPaymentCode(null, content)).toBeNull();
  });

  it("rejects a malformed non-empty provider code even when content has a valid token", () => {
    expect(extractSePayPaymentCode("KL0123456789ABCDEF0", payload.content)).toBeNull();
  });

  it("normalizes case without fuzzy matching or changing the destination token", () => {
    expect(extractSePayPaymentCode(paymentCode.toLowerCase(), payload.content)).toBe(paymentCode);
    expect(extractSePayPaymentCode(null, `Thanh toan ${paymentCode.toLowerCase()}`)).toBe(paymentCode);
    expect(extractSePayPaymentCode(null, `${paymentCode} ${paymentCode.toLowerCase()}`)).toBe(paymentCode);
    expect(extractSePayPaymentCode(paymentCode.toLowerCase(), anotherCode.toLowerCase())).toBeNull();
  });
});
