import { z } from "zod";
import { invoiceDataInputSchema } from "./invoice-data";
import { consistentInvoicePrice, invoiceNetAmountSchema } from "./invoice-price";

export const invoiceDocumentInputSchema = invoiceDataInputSchema.extend({
  customerId: z.string().trim().min(1).max(100).optional(),
  netAmount: invoiceNetAmountSchema.optional(),
  amount: z.string().regex(/^\d+$/, "Tổng tiền phải là số nguyên VND").refine((value) => /^\d+$/.test(value) && BigInt(value) > 0n && BigInt(value) <= 999_999_999_999_999n, "Số tiền phải lớn hơn 0 và nằm trong phạm vi hỗ trợ"),
  vatPercent: z.number().refine((value) => [0, 5, 8, 10].includes(value), "Thuế suất không hợp lệ"),
  dueDate: invoiceDataInputSchema.shape.issueDate,
  period: z.string().refine((value) => !value || /^\d{4}-(0[1-9]|1[0-2])$/.test(value), "Kỳ phải có định dạng YYYY-MM"),
}).strict().refine((value) => value.dueDate >= value.issueDate, { message: "Hạn thanh toán không được trước ngày lập", path: ["dueDate"] }).refine(consistentInvoicePrice, { message: "Tổng tiền không khớp đơn giá và thuế", path: ["netAmount"] });

export type InvoiceDocumentInput = z.infer<typeof invoiceDocumentInputSchema>;

export function invoiceBusinessDate(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
}
