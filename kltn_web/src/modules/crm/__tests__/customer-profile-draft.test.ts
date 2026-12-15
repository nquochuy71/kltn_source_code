import { describe, expect, it } from "vitest";
import { customerProfileDraft, profileFormData, profileTabForField } from "../customer-profile-draft";
import type { CustomerFormData } from "../customer-profile-data";
import { customerSchema } from "../schema";
import { formToObject } from "@/lib/form";

const customer: CustomerFormData = {
  id: "customer-inline", customerType: "DOANH_NGHIEP", name: "Khách kiểm thử", taxCode: "9901234567", identityCard: "079099001234",
  fileCode: "QA-INLINE", address: "Địa chỉ đã lưu", businessField: "Dịch vụ", charterCapital: 0, establishedAt: null,
  legalRepName: "Người đại diện", legalRepTitle: "Giám đốc", legalRepBirthday: null, serviceStatus: "ACTIVE",
  managerId: "manager", assigneeId: "assignee", executorId: "executor", serviceStartAt: new Date("2026-01-01"), serviceStartDate: null,
  scaleNote: "Ghi chú nội bộ", needsReview: true, reviewNote: "Kiểm tra giấy tờ", taxAgent: "Cơ quan thuế", vatMethod: null,
  taxPeriod: "QUY", firstTaxPeriod: "2026-Q1", accountingSoft: "MISA", invoiceSoft: "meInvoice", estimatedDocuments: 0,
  employeeCount: 0, hasPayrollBhxh: false, priorAccountingStatus: "Đã bàn giao", priorTaxObligation: "Không có",
  customFields: { hasImportExport: false, hasBranchesOrPos: "CHUA_RO", legacyValue: "true", tags: ["A", "B"], nested: { kept: true } },
};

describe("inline customer profile draft", () => {
  it("editing one field preserves tax details, assignments, review notes and custom values in the save payload", () => {
    const draft = customerProfileDraft(customer);
    draft.address = "Địa chỉ mới";
    const parsed = customerSchema.parse(formToObject(profileFormData(draft)));
    expect(parsed).toMatchObject({ address: "Địa chỉ mới", charterCapital: 0n, estimatedDocuments: 0, employeeCount: 0,
      managerId: "manager", assigneeId: "assignee", executorId: "executor", needsReview: true, reviewNote: "Kiểm tra giấy tờ",
      hasPayrollBhxh: false, taxPeriod: "QUY", vatMethod: null, accountingSoft: "MISA", invoiceSoft: "meInvoice" });
    expect(JSON.parse(parsed.customFields!)).toEqual(customer.customFields);
    expect(parsed.serviceStartDate?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("keeps edits isolated so cancel can restore the complete saved snapshot", () => {
    const baseline = customerProfileDraft(customer);
    const edited = structuredClone(baseline);
    edited.name = "Tên chưa lưu";
    (edited.customFields.tags as string[]).push("C");
    expect(baseline.name).toBe(customer.name);
    expect(baseline.customFields.tags).toEqual(["A", "B"]);
    expect(customer.customFields).toMatchObject({ tags: ["A", "B"] });
    expect(structuredClone(baseline)).toEqual(customerProfileDraft(customer));
  });

  it("round-trips a household identity through the tax identifier input without converting it to a company tax code", () => {
    const household = customerProfileDraft({ ...customer, customerType: "HO_KINH_DOANH", taxCode: null });
    const saved = customerSchema.parse(formToObject(profileFormData(household)));
    expect(saved).toMatchObject({ taxCode: "", identityCard: "079099001234" });
  });

  it("routes validation errors to the tab containing the field", () => {
    expect(profileTabForField("managerId")).toBe("service");
    expect(profileTabForField("employeeCount")).toBe("tax");
    expect(profileTabForField("legalRepName")).toBe("overview");
  });
});
