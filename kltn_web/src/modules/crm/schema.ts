import { z } from "zod";
import { ServiceStatus, PipelineStage, CustomerType, OnboardingStatus } from "@prisma/client";
import { nullableString, dateOrNull, vndAmountNullable } from "@/lib/zod";

import { normalizeTaxCode, VIETNAM_TAX_CODE_REGEX } from "@/lib/tax-validator";

function nullableEnum(e: Record<string, string | number>) {
  return z.preprocess(
    (v) => (v == null || v === "" ? null : v),
    z.nativeEnum(e).nullable(),
  );
}

export const customerSchema = z.object({
  customerType: z.nativeEnum(CustomerType).default(CustomerType.DOANH_NGHIEP),
  referenceCode: nullableString.optional(),
  identityCard: nullableString,
  taxCode: z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.string().default("")),
  name: z.string().trim().min(1, "Tên khách hàng/Pháp nhân bắt buộc phải nhập"),
  fileCode: nullableString,
  address: nullableString,
  businessField: nullableString,
  charterCapital: vndAmountNullable,
  establishedAt: dateOrNull,
  legalRepName: nullableString,
  legalRepTitle: nullableString,
  legalRepBirthday: dateOrNull,
  serviceStatus: z.preprocess(
    (v) => (v == null || v === "" ? ServiceStatus.LEAD : v),
    z.nativeEnum(ServiceStatus),
  ),
  pipelineStage: nullableEnum(PipelineStage).optional(),
  statusEffectiveAt: dateOrNull,
  pausedUntil: dateOrNull,
  pauseReminderAt: dateOrNull,
  assigneeId: nullableString,
  managerId: nullableString,
  serviceStartAt: dateOrNull,
  executorId: nullableString,
  scaleNote: nullableString,
  needsReview: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()).default(false).optional(),
  reviewNote: nullableString.optional(),
  // Primary contact (onboard creation)
  contactName: nullableString,
  contactPhone: nullableString,
  contactEmail: nullableString,
  taskConfigJson: nullableString,
  customFields: z.string().optional(),

  // Tax accounting profile
  taxAgent: nullableString,
  vatMethod: nullableString,
  taxPeriod: nullableString,
  serviceStartDate: dateOrNull,
  firstTaxPeriod: nullableString,
  accountingSoft: nullableString,
  invoiceSoft: nullableString,
  estimatedDocuments: z.preprocess((v) => (v == null || v === "" ? null : Number(v)), z.number().int().nullable()),
  employeeCount: z.preprocess((v) => (v == null || v === "" ? null : Number(v)), z.number().int().nullable()),
  hasPayrollBhxh: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()).default(false),
  priorAccountingStatus: nullableString,
  priorTaxObligation: nullableString,
  onboardingStatus: nullableEnum(OnboardingStatus),
}).superRefine((data, ctx) => {
  const required = {
    address: "Địa chỉ", businessField: "Lĩnh vực / Ngành nghề", legalRepName: "Người đại diện",
    legalRepTitle: "Chức vụ", managerId: "Quản lý", assigneeId: "Người phụ trách",
  } as const;
  for (const [field, label] of Object.entries(required)) {
    if (!data[field as keyof typeof required]) ctx.addIssue({ code: "custom", path: [field], message: label + " là bắt buộc" });
  }
  const company = data.customerType === CustomerType.DOANH_NGHIEP;
  if ((company && !data.taxCode) || (data.taxCode && (!VIETNAM_TAX_CODE_REGEX.test(data.taxCode) || (company && data.taxCode.length === 12)))) {
    ctx.addIssue({ code: "custom", path: ["taxCode"], message: company
      ? "Nhập MST doanh nghiệp 10 chữ số hoặc MST chi nhánh 13 chữ số."
      : "Nhập MST 10 hoặc 13 chữ số, hoặc số định danh 12 chữ số." });
  }
  if (data.hasPayrollBhxh && (data.employeeCount ?? 0) < 1) {
    ctx.addIssue({ code: "custom", path: ["employeeCount"], message: "Nhập số lao động từ 1 khi có làm lương và BHXH." });
  }
}).transform((data) => {
  const taxCode = normalizeTaxCode(data.taxCode);
  if (data.customerType === CustomerType.HO_KINH_DOANH && /^\d{12}$/.test(taxCode)) {
    return { ...data, taxCode: "", identityCard: taxCode };
  }
  return { ...data, taxCode };
});

export type CustomerInput = z.infer<typeof customerSchema>;

export const contactSchema = z.object({
  name: nullableString,
  title: nullableString,
  phone: nullableString,
  email: nullableString,
  note: nullableString,
  isPrimary: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()).default(false),
});

export type ContactInput = z.infer<typeof contactSchema>;
