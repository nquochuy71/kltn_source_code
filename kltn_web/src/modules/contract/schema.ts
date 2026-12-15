import { z } from "zod";
import { nullableString, dateOrNull } from "@/lib/zod";
import { contractDateErrors } from "./date-validation";
import { contractRequiredErrors } from "./required-fields";

const vatOpt = z.preprocess((v) => (v == null || v === "" ? null : Number(v)), z.number().int().nullable());

export const contractItemSchema = z.object({
  name: z.string().trim().min(1, "Tên dịch vụ bắt buộc"),
  unit: z.string().trim().optional().transform((v) => v || "Tháng"),
  period: z.string().trim().optional().transform((v) => v || ""),
  unitPrice: z.preprocess((value) => String(value ?? "").replace(/[,.\s]/g, ""),
    z.string().regex(/^-?\d+$/, "Nhập đơn giá dịch vụ hợp lệ").transform((value) => BigInt(value))),
  oldUnitPrice: z.preprocess((v) => (v == null || v === "" ? null : Number(v)), z.number().nullable()).optional(),
  oldVatPercent: vatOpt.optional(),
  newVatPercent: vatOpt.optional(),
  applicablePeriod: z.string().trim().max(100).nullable().optional(),
  serviceCatalogId: z.string().trim().nullable().optional(),
  scopeIncluded: z.string().max(10000).nullish(),
  scopeExcluded: z.string().max(10000).nullish(),
  documentVolume: z.string().max(4000).nullish(),
});

export type ContractItemInput = z.infer<typeof contractItemSchema>;

const vatPercent = z.preprocess(
  (v) => (v == null || v === "" ? 8 : Number(v)),
  z.number().int().refine((v) => [0, 8, 10].includes(v), "Thuế suất chỉ 0/8/10%"),
);

const boolFlag = z.preprocess((v) => v === "true" || v === true || v === "on", z.boolean());

const itemsField = z.preprocess(
  (v) => (typeof v === "string" ? JSON.parse(v || "[]") : v ?? []),
  z.array(contractItemSchema),
);

export const contractBillingScheduleSchema = z.object({
  billingCycle: z.preprocess((v) => v == null || v === "" ? null : v, z.enum(["THANG", "QUY", "NAM"]).nullable()).optional(),
  recurringNetFee: z.preprocess(
    (v) => v == null || v === "" ? null : v,
    z.union([z.string().regex(/^\d+$/, "Phí mỗi kỳ phải là số nguyên VND"), z.bigint()]).nullable(),
  ).transform((v) => v == null ? null : BigInt(v)).refine((v) => v == null || (v > 0n && v <= 900_000_000_000_000n), "Phí mỗi kỳ phải lớn hơn 0 và trong phạm vi hỗ trợ").optional(),
});

export const contractSchema = z.object({
  id: nullableString,
  customerId: z.string().min(1, "Chọn khách hàng"),
  docType: z.enum(["HOP_DONG", "PHU_LUC"]).default("HOP_DONG"),
  contractType: z.enum(["DINH_KY", "VU_VIEC"]).default("DINH_KY"),
  templateKind: z.enum(["company", "hkd", "addendum", "addendum_hr", "oneoff"]).default("company"),
  contractCode: nullableString,
  abbr: nullableString,
  vatPercent,
  discountPercent: z.preprocess((v) => Number(v), z.number().min(0).max(100)).optional(),
  ...contractBillingScheduleSchema.shape,
  paymentTerms: z.preprocess((v) => v === "" ? null : v, z.string().trim().max(2000).nullable()).optional(),

  signedAt: dateOrNull,
  effectiveAt: dateOrNull,
  expireAt: dateOrNull,
  serviceStartAt: dateOrNull,
  serviceEndAt: dateOrNull,
  employeeRange: nullableString,

  customerRep: nullableString,
  customerRepGender: nullableString,
  customerRepTitle: nullableString,
  partyAPhone: nullableString,
  dhpEntity: z.enum(["ke-toan", "dai-ly-thue"]).optional(),

  items: itemsField.default([]),
  note: nullableString,

  parentContractId: nullableString,
  refContractNo: nullableString,
  refContractDate: dateOrNull,
  addendumContent: nullableString,
  accumulateToParent: boolFlag.default(false),
}).superRefine((value, context) => {
  for (const [field, message] of Object.entries({ ...contractRequiredErrors(value), ...contractDateErrors(value) })) {
    context.addIssue({ code: "custom", path: [field], message });
  }
  if (value.contractType !== "DINH_KY" || value.recurringNetFee == null) return;
  if (!value.billingCycle) context.addIssue({ code: "custom", path: ["billingCycle"], message: "Chọn chu kỳ khi cấu hình phí mỗi kỳ" });
  if (!value.serviceStartAt && !value.effectiveAt) context.addIssue({ code: "custom", path: ["serviceStartAt"], message: "Chọn tháng bắt đầu dịch vụ khi cấu hình phí mỗi kỳ" });
});

export type ContractInput = z.infer<typeof contractSchema>;

export const contractNoteSchema = z.object({
  id: z.string().trim().min(1, "Thiếu mã hợp đồng"),
  note: nullableString,
  expectedNote: z.string().nullable(),
}).strict();

export type ContractNoteInput = z.infer<typeof contractNoteSchema>;
