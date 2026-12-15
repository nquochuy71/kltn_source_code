import { describe, expect, it } from "vitest";
import { initialInvoiceFields, invoiceAmounts, type InvoiceWorkspaceData } from "../invoice-workspace";

const data: InvoiceWorkspaceData = { invoice: null, company: null, actor: { id: "u", name: "Test", email: "test@example.invalid" }, creator: null, customers: [], canWrite: true, canPay: true, today: "2026-10-10" };
describe("financial amounts without generating a local VAT document", () => {
  it("calculates VAT once and returns only financial totals", () => {
    const fields = { ...initialInvoiceFields(data, "i"), netAmount: undefined, amount: "5500000", vatPercent: 10 };
    expect(invoiceAmounts(fields)).toEqual({ net: "5000000", vat: "500000", gross: "5500000", vatPercent: 10 });
    expect(invoiceAmounts({ ...fields, amount: "" })).toMatchObject({ gross: "0" });
    expect(invoiceAmounts({ ...fields, amount: "-1" })).toBeNull();
    expect(invoiceAmounts({ ...fields, netAmount: "abc" })).toBeNull();
  });
});
