import { z } from "zod";

export const SERVICE_CATEGORIES = [
  "KE_TOAN_THUE",
  "Kế toán",
  "Thuế",
  "HR",
] as const;

export const SERVICE_TYPES = [
  "RECURRING",
  "YEARLY",
  "ONE_OFF",
] as const;

export const TAX_PERIOD_TYPES = [
  "MONTHLY",
  "QUARTERLY",
  "FLEXIBLE",
  "YEARLY",
  "NONE",
] as const;

export const SERVICE_UNITS = [
  "Gói",
  "Tháng",
  "Quý",
  "Năm",
  "Dự án",
  "Vụ việc",
  "Vị trí",
  "Khóa",
  "Giờ",
  "Người",
] as const;

export const serviceCatalogSchema = z.object({
  code: z.string().trim().min(1, "Mã dịch vụ không được trống"),
  name: z.string().trim().min(1, "Tên dịch vụ không được trống"),
  category: z.string().trim().min(1, "Phân loại không được trống"),
  description: z.string().trim().nullable().optional(),
  basePrice: z.coerce.number().min(0, "Giá bán không được âm"),
  costPrice: z.coerce.number().min(0, "Giá vốn không được âm").nullable().optional(),
  unit: z.string().trim().min(1, "Đơn vị tính không được trống"),
  active: z.boolean().default(true),
  taskCategoryId: z.string().trim().nullable().optional(),
  serviceType: z.enum(SERVICE_TYPES).default("RECURRING"),
  taxPeriodType: z.enum(TAX_PERIOD_TYPES).default("FLEXIBLE"),
  billingCycles: z.array(z.string()).default(["THANG"]),
  vatPercent: z.coerce.number().int().min(0).max(100).default(8),
});

export type ServiceCatalogInput = z.infer<typeof serviceCatalogSchema>;

