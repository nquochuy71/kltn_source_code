import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { invoiceBusinessDate } from "./invoice-workflow";
import { isIsoDate, resolveWorkDate } from "@/modules/timekeeping/work-calendar";
import { loadCalendarContext } from "@/modules/timekeeping/calendar-service";

import { misaInvoiceDateSchema } from "./misa-invoice-date-input";
export { misaInvoiceDateSchema } from "./misa-invoice-date-input";

export class MisaDateError extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}
const nextDate = (date: string) => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
};

/** Company working week and declared public holidays; personal/company days off do not extend a tax deadline. */
export async function getMisaInvoiceDatePolicy(invoiceDate: string, db: Prisma.TransactionClient = prisma, now = new Date()) {
  if (!isIsoDate(invoiceDate)) throw new MisaDateError("INVOICE_DATE_REQUIRED", "Vui lòng chọn ngày lập hóa đơn hợp lệ.");
  const today = invoiceBusinessDate(now);
  let end = invoiceDate;
  for (let i = 0; i < 32; i++) end = nextDate(end);
  const context = await loadCalendarContext(invoiceDate, end, db);
  // Never invent a legal workweek from the attendance module's default.
  const settings = context.settings.filter(item => invoiceBusinessDate(new Date(item.effectiveDate)) <= invoiceDate);
  if (!settings.length) throw new MisaDateError("INVOICE_DATE_CALENDAR", "Chưa có lịch làm việc có hiệu lực để tính hạn ký/gửi. Kiểm tra cấu hình lịch công ty.");
  const exceptions = context.exceptions.filter(item => item.type !== "COMPANY_OFF");
  let deadline = invoiceDate;
  let found = false;
  for (let i = 0; i < 32; i++) {
    deadline = nextDate(deadline);
    if (resolveWorkDate(deadline, context.settings, exceptions).isWorkingDay) { found = true; break; }
  }
  if (!found) throw new MisaDateError("INVOICE_DATE_CALENDAR", "Không xác định được ngày làm việc tiếp theo. Cần kiểm tra lịch công ty.");
  return { today, deadline, future: invoiceDate > today, overdue: today > deadline };
}

export async function assertMisaInvoiceDate(raw: unknown, db: Prisma.TransactionClient = prisma, now = new Date()) {
  const input = misaInvoiceDateSchema.parse(raw);
  const policy = await getMisaInvoiceDatePolicy(input.invoiceDate, db, now);
  if (policy.future) throw new MisaDateError("INVOICE_DATE_FUTURE", "Ngày lập hóa đơn điện tử không được ở tương lai.");
  if (policy.overdue) throw new MisaDateError("INVOICE_DATE_OVERDUE", `Đã quá hạn ký/gửi (${policy.deadline.split("-").reverse().join("/")}). Cần kế toán xử lý trường hợp chậm; không tự đổi ngày hóa đơn.`);
  return { ...input, ...policy };
}

export function savedMisaInvoiceDate(issue: { invoiceDate?: string | null; payload?: unknown } | null | undefined) {
  if (issue?.invoiceDate && isIsoDate(issue.invoiceDate)) return issue.invoiceDate;
  const payload = issue?.payload;
  // Legacy requests keep the exact date already sent to MISA, never the receivable's date.
  if (payload && typeof payload === "object" && "InvDate" in payload && typeof payload.InvDate === "string") {
    const date = payload.InvDate.slice(0, 10);
    if (isIsoDate(date)) return date;
  }
  return null;
}

export function storedMisaDateInput(issue: { invoiceDate?: string | null; payload?: unknown }) {
  return { invoiceDate: savedMisaInvoiceDate(issue) };
}
