import { z } from "zod";
import { isoToVn } from "@/lib/date-vn";
import { addInvoiceVat } from "./invoice-price";

const text = z.string().trim().min(1, "Vui lòng điền thông tin bắt buộc").max(300);
const taxCode = z.string().trim().regex(/^(?:\d{10}|\d{12}|\d{10}-?\d{3})$/, "MST/CCCD phải có 10, 12 hoặc 13 chữ số (Thông tư 90/2026/TT-BTC)");

// Internal invoice data only. This module never renders or issues a tax invoice.
// Optional legacy seller fields remain readable; MISA supplies the actual seller identity.
export const invoiceDataInputSchema = z.object({
  invoiceId: z.string().trim().min(1).max(100),
  sellerName: z.string().trim().max(300).default(""),
  sellerTaxCode: z.string().trim().max(14).default(""),
  sellerAddress: z.string().trim().max(300).default(""),
  sellerPhone: z.string().trim().max(30).default(""),
  sellerBankAccount: z.string().trim().max(150).default(""),
  buyerAddress: text,
  description: z.string().trim().min(1, "Vui lòng nhập tên dịch vụ").max(500),
  issueDate: z.string().refine((value) => Boolean(isoToVn(value)), "Ngày lập không hợp lệ"),
  taxInvoiceDate: z.string().refine(value => !value || Boolean(isoToVn(value)), "Ngày lập hóa đơn không hợp lệ").optional(),
  paymentMethod: z.enum(["TM", "CK", "TM/CK"]),
}).strict();

export type InvoiceDataInput = z.infer<typeof invoiceDataInputSchema>;

export function splitVatInclusive(gross: bigint, rate: number) {
  if (gross <= 0n) throw new Error("Tổng tiền phải lớn hơn 0");
  if (![0, 5, 8, 10].includes(rate)) throw new Error("Thuế suất chưa xác định hoặc không được hỗ trợ");
  const denominator = BigInt(100 + rate);
  const net = (gross * 100n + denominator / 2n) / denominator;
  return { net, vat: gross - net, gross };
}

const digits = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

function readGroup(value: number, full: boolean) {
  const hundreds = Math.floor(value / 100);
  const tens = Math.floor(value / 10) % 10;
  const units = value % 10;
  const words: string[] = [];
  if (hundreds || full) words.push(digits[hundreds], "trăm");
  if (tens > 1) words.push(digits[tens], "mươi");
  else if (tens === 1) words.push("mười");
  else if (units && (hundreds || full)) words.push("lẻ");
  if (units) words.push(units === 1 && tens > 1 ? "mốt" : units === 5 && tens > 0 ? "lăm" : digits[units]);
  return words.join(" ");
}

export function dongInWords(amount: bigint): string {
  if (amount < 0n || amount > 999_999_999_999_999n) throw new Error("Số tiền nằm ngoài phạm vi hỗ trợ");
  if (amount === 0n) return "Không đồng";
  const groups: number[] = [];
  let rest = amount;
  while (rest > 0n) {
    groups.push(Number(rest % 1000n));
    rest /= 1000n;
  }
  const scales = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ"];
  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    if (groups[i]) words.push(readGroup(groups[i], i < groups.length - 1), scales[i]);
  }
  const result = `${words.filter(Boolean).join(" ")} đồng`;
  return result.charAt(0).toUpperCase() + result.slice(1);
}

export const invoiceDataSnapshotSchema = z.object({
  version: z.literal(1),
  // DEMO is accepted only to read historical snapshots, never as a published document.
  mode: z.enum(["DATA", "DEMO"]),
  seller: z.object({ name: z.string().max(300), taxCode: z.string().max(14), address: z.string().max(300), phone: z.string(), bankAccount: z.string() }),
  buyer: z.object({ name: text, taxCode, address: text }),
  receivableNumber: z.string(),
  period: z.string().nullable(),
  issueDate: z.string(),
  taxInvoiceDate: z.string().optional(),
  paymentMethod: z.enum(["TM", "CK", "TM/CK"]),
  description: z.string(),
  vatPercent: z.number(),
  net: z.string().regex(/^\d+$/),
  vat: z.string().regex(/^\d+$/),
  gross: z.string().regex(/^\d+$/),
  amountInWords: z.string(),
});

export type InvoiceDataSnapshot = z.infer<typeof invoiceDataSnapshotSchema>;

export function buildInvoiceDataSnapshot(input: InvoiceDataInput & { netAmount?: string }, invoice: {
  number: string | null;
  period: string | null;
  amount: bigint;
  vatPercent: number | null;
  customer: { name: string; taxCode: string | null };
}): InvoiceDataSnapshot {
  if (invoice.vatPercent === null) throw new Error("Khoản phải thu chưa có thuế suất VAT");
  const amounts = input.netAmount === undefined ? splitVatInclusive(invoice.amount, invoice.vatPercent) : addInvoiceVat(BigInt(input.netAmount), invoice.vatPercent);
  if (amounts.gross !== invoice.amount) throw new Error("Tổng tiền không khớp đơn giá và thuế");
  return invoiceDataSnapshotSchema.parse({
    version: 1,
    mode: "DATA",
    seller: { name: input.sellerName, taxCode: input.sellerTaxCode, address: input.sellerAddress, phone: input.sellerPhone, bankAccount: input.sellerBankAccount },
    buyer: { name: invoice.customer.name, taxCode: invoice.customer.taxCode, address: input.buyerAddress },
    receivableNumber: invoice.number ?? "",
    period: invoice.period,
    issueDate: input.issueDate,
    ...(input.taxInvoiceDate !== undefined ? { taxInvoiceDate: input.taxInvoiceDate } : {}),
    paymentMethod: input.paymentMethod,
    description: input.description,
    vatPercent: invoice.vatPercent,
    net: amounts.net.toString(),
    vat: amounts.vat.toString(),
    gross: amounts.gross.toString(),
    amountInWords: dongInWords(amounts.gross),
  });
}
