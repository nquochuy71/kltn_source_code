import type { CustomerFormData } from "./customer-profile-data";

const textFields = [
  "customerType", "name", "taxCode", "identityCard", "fileCode", "address", "businessField", "charterCapital",
  "establishedAt", "legalRepName", "legalRepTitle", "legalRepBirthday", "serviceStatus", "managerId", "assigneeId",
  "executorId", "serviceStartAt", "serviceStartDate", "scaleNote", "reviewNote", "taxAgent", "vatMethod", "taxPeriod",
  "firstTaxPeriod", "accountingSoft", "invoiceSoft", "estimatedDocuments", "employeeCount", "priorAccountingStatus", "priorTaxObligation",
] as const;
const dates = new Set<string>(["establishedAt", "legalRepBirthday", "serviceStartAt", "serviceStartDate"]);
export type ProfileTextField = typeof textFields[number];
export type ProfileField = ProfileTextField | "needsReview" | "hasPayrollBhxh";
export type CustomerProfileDraft = Record<ProfileTextField, string> & {
  needsReview: boolean;
  hasPayrollBhxh: boolean;
  customFields: Record<string, unknown>;
};

export function customerProfileDraft(customer: CustomerFormData): CustomerProfileDraft {
  const fields = Object.fromEntries(textFields.map((key) => {
    const value = customer[key];
    return [key, value == null ? "" : dates.has(key) ? new Date(value).toISOString().slice(0, 10) : String(value)];
  })) as Record<ProfileTextField, string>;
  return { ...fields,
    taxCode: customer.taxCode || (customer.customerType === "HO_KINH_DOANH" ? customer.identityCard : "") || "",
    serviceStartDate: fields.serviceStartDate || fields.serviceStartAt,
    needsReview: customer.needsReview,
    hasPayrollBhxh: customer.hasPayrollBhxh ?? false,
    customFields: customer.customFields && typeof customer.customFields === "object" && !Array.isArray(customer.customFields)
      ? structuredClone(customer.customFields) as Record<string, unknown> : {},
  };
}

export function profileFormData(draft: CustomerProfileDraft): FormData {
  const form = new FormData();
  for (const key of textFields) form.set(key, draft[key]);
  form.set("needsReview", String(draft.needsReview));
  form.set("hasPayrollBhxh", String(draft.hasPayrollBhxh));
  form.set("customFields", JSON.stringify(draft.customFields));
  return form;
}

export function profileTabForField(field: string): "overview" | "tax" | "service" {
  if (["managerId", "assigneeId", "executorId", "needsReview", "reviewNote", "scaleNote"].includes(field)) return "service";
  if (["taxAgent", "vatMethod", "taxPeriod", "firstTaxPeriod", "serviceStartDate", "serviceStartAt", "accountingSoft", "invoiceSoft",
    "estimatedDocuments", "employeeCount", "hasPayrollBhxh", "priorAccountingStatus", "priorTaxObligation",
    "custom.annualRevenueRange", "custom.hasImportExport", "custom.hasBranchesOrPos"].includes(field)) return "tax";
  return "overview";
}
