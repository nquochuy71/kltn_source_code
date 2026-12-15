import { describe, expect, it } from "vitest";
import { initialInvoiceFields, type InvoiceWorkspaceData } from "../invoice-workspace";
import { invoiceDraftInputSchema } from "../invoice-draft";
import { invoiceFieldErrors } from "../invoice-field-errors";
import { contractSchema } from "@/modules/contract/schema";

const data: InvoiceWorkspaceData = {
  actor: { id: "tester", name: "Synthetic tester", email: "tester@example.invalid" },
  creator: null, company: null, customers: [], canWrite: true, canPay: true, today: "2026-10-18",
  invoice: {
    id: "draft", customerId: "customer", number: "DRAFT-test", status: "DRAFT", amount: "3300000", paidAmount: "0",
    issueDate: "", dueDate: "", period: "2026-10", vatPercent: 10, isOpening: false, currency: "VND", note: null, referenceCode: null,
    contractId: "contract", createdAt: "2026-10-18T00:00:00Z", contract: { serviceType: "Kế toán thử" },
    customer: { id: "customer", name: "Synthetic buyer", taxCode: "0300000000", address: "Địa chỉ thử" }, vatDemo: null,
  },
};

describe("review generated drafts before posting", () => {
  it("reopens an undated draft without filling today, the first day of its period, or a guessed deadline", () => {
    const fields = initialInvoiceFields(data, "draft");
    expect(fields).toMatchObject({ issueDate: "", dueDate: "", period: "2026-10", netAmount: "3000000", contractId: "contract" });
    expect(invoiceDraftInputSchema.safeParse(fields).success).toBe(true);
    expect(invoiceFieldErrors(fields, true, "0300000000")).toHaveProperty("issueDate");
    expect(invoiceFieldErrors(fields, true, "0300000000")).toHaveProperty("dueDate");
  });
  it("accepts explicit reviewed dates without changing the service period", () => {
    const fields = { ...initialInvoiceFields(data, "draft"), issueDate: "2026-11-02", dueDate: "2026-11-20" };
    expect(invoiceFieldErrors(fields, true, "0300000000")).not.toHaveProperty("issueDate");
    expect(fields.period).toBe("2026-10");
  });
  it("validates explicit cycle fees without inferring them from total line items", () => {
    const raw = { customerId: "c", customerRep: "Người đại diện thử nghiệm", signedAt: "2026-01-01", effectiveAt: "2026-01-01",
      serviceStartAt: "2026-01-01", expireAt: "2026-12-31", serviceEndAt: "2026-12-31",
      billingCycle: "QUY", recurringNetFee: "3000000", paymentTerms: "Theo thỏa thuận",
      items: [{ name: "Dịch vụ năm", unitPrice: "1000000", period: "12" }] };
    expect(contractSchema.parse(raw)).toMatchObject({ billingCycle: "QUY", recurringNetFee: 3_000_000n, paymentTerms: "Theo thỏa thuận" });
    expect(contractSchema.parse({ ...raw, recurringNetFee: "" }).recurringNetFee).toBeNull();
    for (const recurringNetFee of ["0", "-1", "not-money", "99999999999999999999999"]) {
      expect(contractSchema.safeParse({ ...raw, recurringNetFee }).success).toBe(false);
    }
    expect(contractSchema.safeParse({ ...raw, billingCycle: "unknown" }).success).toBe(false);
    expect(contractSchema.safeParse({ ...raw, billingCycle: "" }).success).toBe(false);
    expect(contractSchema.safeParse({ ...raw, serviceStartAt: "" }).success).toBe(false);
  });
});
