import type { Customer } from "@prisma/client";

const profileFields = [
  "id", "customerType", "name", "taxCode", "identityCard", "fileCode", "address",
  "businessField", "establishedAt", "legalRepName", "legalRepTitle", "legalRepBirthday",
  "serviceStatus", "managerId", "assigneeId", "executorId", "serviceStartAt", "serviceStartDate",
  "scaleNote", "needsReview", "reviewNote", "customFields", "taxAgent", "vatMethod", "taxPeriod",
  "firstTaxPeriod", "accountingSoft", "invoiceSoft", "estimatedDocuments", "employeeCount",
  "hasPayrollBhxh", "priorAccountingStatus", "priorTaxObligation",
] as const satisfies readonly (keyof Customer)[];

type ProfileFields = Pick<Customer, typeof profileFields[number]>;
export type CustomerFormData = ProfileFields & { charterCapital: number | null };

/** Keep related records and financial balances out of the client-side editor payload. */
export function toCustomerFormData(customer: Customer): CustomerFormData {
  const fields = Object.fromEntries(profileFields.map((field) => [field, customer[field]])) as ProfileFields;
  return { ...fields, charterCapital: customer.charterCapital == null ? null : Number(customer.charterCapital) };
}
