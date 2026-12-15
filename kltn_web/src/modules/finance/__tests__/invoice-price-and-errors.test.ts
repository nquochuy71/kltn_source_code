import { describe, expect, it } from "vitest";
import { addInvoiceVat } from "../invoice-price";
import { invoiceDraftInputSchema } from "../invoice-draft";
import { invoiceFieldErrors } from "../invoice-field-errors";
import { buildInvoiceDataSnapshot } from "../invoice-data";
import { initialInvoiceFields, type InvoiceWorkspaceData } from "../invoice-workspace";

const input = { invoiceId: "i", customerId: "c", sellerName: "Đơn vị thử", sellerTaxCode: "0300000000", sellerAddress: "Địa chỉ thử", sellerPhone: "", sellerBankAccount: "", buyerAddress: "Địa chỉ thử", description: "Dịch vụ", issueDate: "2026-10-11", dueDate: "2026-10-26", period: "2026-10", netAmount: "5000000", amount: "5400000", vatPercent: 8, paymentMethod: "CK" as const, referenceCode: "", note: "" };
describe("net price entry and field-specific invoice validation", () => {
  it("retains a separately chosen tax date when the confirmed document is reopened", () => {
    const snapshot = buildInvoiceDataSnapshot({ ...input, taxInvoiceDate: "2026-11-20" }, { number: "INV-2026-000001", period: input.period, amount: 5_400_000n, vatPercent: 8, customer: { name: "Khách thử", taxCode: "0310000000" } });
    const data: InvoiceWorkspaceData = {
      invoice: { id: "i", customerId: "c", number: "INV-2026-000001", status: "POSTED", amount: "5400000", paidAmount: "0", issueDate: "2026-10-11", dueDate: "2026-10-26", period: "2026-10", vatPercent: 8, isOpening: false, currency: "VND", note: null, referenceCode: null, contractId: null, createdAt: "2026-10-11T00:00:00Z", customer: { id: "c", name: "Khách thử", taxCode: "0310000000", address: "" }, vatDemo: { id: "doc", number: "INV-2026-000001", snapshot, createdById: "u" } },
      today: "2026-11-20", actor: { id: "u", name: "Kế toán thử", email: "test@example.invalid" }, creator: null, company: null, customers: [], canWrite: true, canPay: false,
    };
    expect(initialInvoiceFields(data, "i")).toMatchObject({ issueDate: "2026-10-11", taxInvoiceDate: "2026-11-20" });
  });
  it("adds VAT exactly once and rounds VND using integers", () => {
    expect(addInvoiceVat(5_000_000n, 8)).toEqual({ net: 5_000_000n, vat: 400_000n, gross: 5_400_000n });
    expect(addInvoiceVat(55n, 10)).toEqual({ net: 55n, vat: 6n, gross: 61n });
    expect(addInvoiceVat(55n, 0)).toEqual({ net: 55n, vat: 0n, gross: 55n });
    expect(invoiceDraftInputSchema.safeParse(input).success).toBe(true);
    expect(invoiceDraftInputSchema.safeParse({ ...input, amount: "5000000" }).success).toBe(false);
  });
  it("preserves entered net in the frozen snapshot instead of reverse-calculating it", () => {
    expect(buildInvoiceDataSnapshot({ ...input, netAmount: "55" }, { amount: 61n, vatPercent: 10, number: "INV", period: input.period, customer: { name: "Khách thử", taxCode: "0310000000" } })).toMatchObject({ net: "55", vat: "6", gross: "61" });
  });
  it("validates buyer/date/money but does not demand a locally fabricated seller", () => {
    const errors = invoiceFieldErrors({ ...input, sellerTaxCode: "123", dueDate: "2026-10-01", netAmount: "", amount: "" }, true, "456");
    expect(errors).toMatchObject({ customerId: expect.stringContaining("MST"), dueDate: expect.stringContaining("trước"), netAmount: expect.any(String) });
    expect(errors).not.toHaveProperty("sellerTaxCode");
    expect(invoiceFieldErrors(input, true, "0310000000")).toEqual({});
    expect(invoiceFieldErrors({ ...input, sellerTaxCode: "" }, false)).toEqual({});
  });
  it("invalid amount strings do not throw while collecting errors", () => {
    expect(() => invoiceFieldErrors({ ...input, amount: "abc", netAmount: "abc" }, true)).not.toThrow();
  });
  it("does not silently add a dong to an old tax-inclusive draft with a rounding difference", () => {
    const data = { invoice: { id: "i", customerId: "c", amount: "60", issueDate: "2026-10-11", status: "DRAFT", vatPercent: 10, customer: { address: "" }, vatDemo: null }, today: "2026-10-11" } as InvoiceWorkspaceData;
    const fields = initialInvoiceFields(data, "i");
    expect(fields.amount).toBe("60");
    expect(fields.netAmount).toBeUndefined();
  });
});
