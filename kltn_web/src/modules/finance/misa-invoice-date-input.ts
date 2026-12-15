import { z } from "zod";
import { isIsoDate } from "@/modules/timekeeping/work-calendar";

export const misaInvoiceDateSchema = z.object({
  invoiceDate: z.string().refine(isIsoDate, "Vui lòng chọn ngày lập hóa đơn hợp lệ."),
}).strict();
export type MisaInvoiceDateInput = z.infer<typeof misaInvoiceDateSchema>;
