import { describe, expect, it } from "vitest";
import { buildInvoiceDataSnapshot, dongInWords, splitVatInclusive, invoiceDataInputSchema, invoiceDataSnapshotSchema } from "../invoice-data";

const input = {
  invoiceId: "invoice-1", sellerName: "Công ty Demo", sellerTaxCode: "0300000000", sellerAddress: "Địa chỉ demo",
  sellerPhone: "", sellerBankAccount: "", buyerAddress: "Địa chỉ khách demo", description: "Dịch vụ kế toán",
  issueDate: "2026-10-10", paymentMethod: "CK" as const,
};
const invoice = { number: "INV-001", period: "2026-10", amount: 5_500_000n, vatPercent: 10, customer: { name: "Khách demo", taxCode: "0310000000" } };

describe("internal invoice data and VAT calculations (not issuance)", () => {
  it("splits gross inclusive of VAT without charging VAT twice", () => {
    expect(splitVatInclusive(5_500_000n, 10)).toEqual({ net: 5_000_000n, vat: 500_000n, gross: 5_500_000n });
  });
  it.each([0, 5, 8, 10])("preserves net + VAT = gross at %i%% after rounding", (rate) => {
    const result = splitVatInclusive(1_234_567n, rate);
    expect(result.net + result.vat).toBe(result.gross);
    expect(result.vat >= 0n).toBe(true);
  });
  it("preserves zero VAT", () => {
    expect(splitVatInclusive(1_000_000n, 0)).toEqual({ net: 1_000_000n, vat: 0n, gross: 1_000_000n });
  });
  it("rejects unsupported rates and invalid amounts", () => {
    expect(() => splitVatInclusive(100n, 7)).toThrow("Thuế suất");
    expect(() => splitVatInclusive(0n, 8)).toThrow("Tổng tiền");
    expect(() => splitVatInclusive(-1n, 8)).toThrow("Tổng tiền");
  });
  it("keeps money exact beyond JavaScript safe integers", () => {
    const result = splitVatInclusive(999_999_999_999_999n, 8);
    expect(result.net + result.vat).toBe(999_999_999_999_999n);
  });
  it("validates dates, tax codes and unknown client-controlled fields", () => {
    expect(invoiceDataInputSchema.safeParse(input).success).toBe(true);
    expect(invoiceDataInputSchema.safeParse({ ...input, issueDate: "2026-02-31" }).success).toBe(false);
    expect(invoiceDataInputSchema.safeParse({ ...input, sellerTaxCode: "", sellerName: "", sellerAddress: "" }).success).toBe(true);
    expect(invoiceDataInputSchema.safeParse({ ...input, gross: "1" }).success).toBe(false);
  });
  it("creates a serializable snapshot independent of customer edits", () => {
    const customer = { ...invoice.customer };
    const snapshot = buildInvoiceDataSnapshot(input, { ...invoice, customer });
    customer.name = "Tên đã đổi";
    expect(snapshot.buyer.name).toBe("Khách demo");
    expect(snapshot.mode).toBe("DATA");
    expect(invoiceDataSnapshotSchema.safeParse({ ...snapshot, mode: "DEMO" }).success).toBe(true);
    expect(snapshot.net).toBe("5000000");
    expect(snapshot.amountInWords).toBe("Năm triệu năm trăm nghìn đồng");
    expect(() => JSON.stringify(snapshot)).not.toThrow();
  });
  it("rejects missing buyer tax code and unknown tax rate", () => {
    expect(() => buildInvoiceDataSnapshot(input, { ...invoice, customer: { name: "Khách", taxCode: null } })).toThrow();
    expect(() => buildInvoiceDataSnapshot(input, { ...invoice, vatPercent: null })).toThrow("thuế suất");
  });
  it.each([
    [0n, "Không đồng"], [15n, "Mười lăm đồng"], [21n, "Hai mươi mốt đồng"],
    [1001n, "Một nghìn không trăm lẻ một đồng"], [1_000_000_000n, "Một tỷ đồng"],
    [1_000_000_000_000n, "Một nghìn tỷ đồng"],
  ])("reads %s in Vietnamese", (amount, expected) => {
    expect(dongInWords(amount)).toBe(expected);
  });
});
