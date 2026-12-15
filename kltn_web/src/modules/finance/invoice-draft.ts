import { z } from "zod";
import { isoToVn } from "@/lib/date-vn";
import { consistentInvoicePrice, invoiceNetAmountSchema } from "./invoice-price";

export const invoiceDraftInputSchema = z.object({
  invoiceId: z.string().trim().min(1).max(100),
  customerId: z.string().trim().min(1, "Vui lòng chọn khách hàng").max(100),
  contractId: z.string().trim().min(1).max(100).nullable().optional(),
  netAmount: invoiceNetAmountSchema.optional(),
  sellerName: z.string().trim().max(300),
  sellerTaxCode: z.string().trim().max(14),
  sellerAddress: z.string().trim().max(300),
  sellerPhone: z.string().trim().max(30),
  sellerBankAccount: z.string().trim().max(150),
  buyerAddress: z.string().trim().max(300),
  description: z.string().trim().max(500),
  issueDate: z.string().refine((value) => !value || Boolean(isoToVn(value)), "Ngày lập không hợp lệ"),
  taxInvoiceDate: z.string().refine(value => !value || Boolean(isoToVn(value)), "Ngày lập hóa đơn không hợp lệ").optional(),
  dueDate: z.string().refine((value) => !value || Boolean(isoToVn(value)), "Hạn thanh toán không hợp lệ"),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Vui lòng chọn kỳ phí"),
  amount: z.string().regex(/^\d+$/, "Tổng tiền phải là số nguyên VND").refine((value) => /^\d+$/.test(value) && BigInt(value) > 0n && BigInt(value) <= 999_999_999_999_999n, "Số tiền phải lớn hơn 0 và nằm trong phạm vi hỗ trợ"),
  vatPercent: z.number().refine((value) => [0, 5, 8, 10].includes(value), "Thuế suất không hợp lệ"),
  paymentMethod: z.enum(["TM", "CK", "TM/CK"]),
  referenceCode: z.string().trim().max(100),
  note: z.string().trim().max(2000),
}).strict().refine((value) => !value.dueDate || value.dueDate >= value.issueDate, { message: "Hạn thanh toán không được trước ngày lập", path: ["dueDate"] }).refine(consistentInvoicePrice, { message: "Tổng tiền không khớp đơn giá và thuế", path: ["netAmount"] });

export const invoiceDraftSnapshotSchema = z.object({
  version: z.literal(1),
  kind: z.literal("DRAFT_FORM"),
  fields: invoiceDraftInputSchema,
}).strict();

export type InvoiceDraftInput = z.infer<typeof invoiceDraftInputSchema>;
