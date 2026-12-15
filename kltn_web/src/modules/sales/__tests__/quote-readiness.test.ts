import { describe, expect, it } from "vitest";
import { getQualificationIssue, getQuotedStageIssue, getQuoteSendIssue } from "../lib/quote-readiness";

const item = { serviceName: "Kế toán hàng tháng", billingType: "DINH_KY_THANG", quantity: 1, unitPrice: 100, status: "ACTIVE" };
const lead = { title: "QA quote", companyName: "QA company", contactEmail: "customer@example.com",
  businessField: "QA services", taxPeriod: "THANG", firstTaxPeriod: "2026-11", estimatedDocuments: 20,
  items: [item], value: 110 };
const input = { lead, items: [item], vatPercent: 10, discountPercent: 0 };

describe("shared quote requirements", () => {
  it("accepts complete specialist information and a valid quote", () => {
    expect(getQuoteSendIssue(input)).toBeNull();
    expect(getQuotedStageIssue(lead)).toBeNull();
  });

  it.each(["businessField", "firstTaxPeriod"])("identifies the specialist field %s when it is missing", (field) => {
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, [field]: "" } })?.section).toBe("tax");
  });

  it("distinguishes a missing document count from a negative number", () => {
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, estimatedDocuments: null } })?.message).toContain("Vui lòng nhập");
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, estimatedDocuments: -1 } })?.message).toContain("không được nhỏ hơn 0");
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, estimatedDocuments: 0 } })).toBeNull();
  });

  it.each([NaN, Infinity])("rejects an unusable document count %s", (estimatedDocuments) => {
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, estimatedDocuments } })).not.toBeNull();
  });

  it("requires saved opportunity information even when the draft fields are filled", () => {
    expect(getQuoteSendIssue({ ...input, unsavedSection: "tax" })).toMatchObject({ section: "tax", message: expect.stringContaining("Hãy lưu") });
  });

  it("does not force monthly/quarterly survey fields onto a one-off service", () => {
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, firstTaxPeriod: null, estimatedDocuments: null },
      items: [{ ...item, serviceName: "QA consulting", billingType: "ONEOFF" }] })).toBeNull();
  });

  it("uses the chosen catalog's tax period and ignores removed periodic services", () => {
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, firstTaxPeriod: null, estimatedDocuments: null },
      items: [{ ...item, serviceCatalogId: "catalog-qa", billingType: "ONEOFF", serviceName: "QA consulting" }],
      catalog: [{ id: "catalog-qa", taxPeriodType: "MONTHLY" }] })?.section).toBe("tax");
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, firstTaxPeriod: null, estimatedDocuments: null },
      items: [{ ...item, status: "REMOVED" }, { ...item, serviceName: "QA consulting", billingType: "ONEOFF" }] })).toBeNull();
  });

  it.each([null, "invalid-email"])("requires a valid recipient: %s", (contactEmail) => {
    expect(getQuoteSendIssue({ ...input, lead: { ...lead, contactEmail } })?.section).toBe("essential");
  });

  it.each([
    { quantity: 0 }, { quantity: 1.5 }, { unitPrice: -1 }, { serviceName: "" }, { status: "REMOVED" },
  ])("disables sending an invalid quote line %o", (patch) => {
    expect(getQuoteSendIssue({ ...input, items: [{ ...item, ...patch }] })?.section).toBe("quote");
  });

  it("does not use a stale stored total to enable an empty/zero-value quote", () => {
    expect(getQuoteSendIssue({ ...input, items: [] })?.section).toBe("quote");
    expect(getQuoteSendIssue({ ...input, items: [{ ...item, unitPrice: 0 }] })?.section).toBe("quote");
  });

  it("requires a valid tax/discount rate and a positive post-discount total", () => {
    expect(getQuoteSendIssue({ ...input, vatPercent: 101 })?.section).toBe("quote");
    expect(getQuoteSendIssue({ ...input, discountPercent: 100 })?.section).toBe("quote");
  });

  it("keeps basic opportunity requirements shared with stage transitions", () => {
    expect(getQualificationIssue({ ...lead, title: "" })?.section).toBe("essential");
    expect(getQuotedStageIssue({ ...lead, businessField: "" })?.section).toBe("tax");
    expect(getQuotedStageIssue({ ...lead, taxPeriod: "" })?.section).toBe("tax");
  });
});
