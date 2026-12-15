import { invoiceDraftInputSchema, type InvoiceDraftInput } from "./invoice-draft";
import { invoiceDocumentInputSchema } from "./invoice-workflow";
import type { ZodError } from "zod";

export type InvoiceFieldErrors = Partial<Record<keyof InvoiceDraftInput, string>>;

export function invoiceZodFieldErrors(error: ZodError): InvoiceFieldErrors {
  const errors: InvoiceFieldErrors = {};
  for (const issue of error.issues) {
    const path = issue.path[0];
    const key = (path === "amount" ? "netAmount" : path === "buyer" ? "customerId" : path === "seller" ? `seller${String(issue.path[1]).charAt(0).toUpperCase()}${String(issue.path[1]).slice(1)}` : path) as keyof InvoiceDraftInput;
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return errors;
}

export function invoiceDocumentFields(fields: InvoiceDraftInput) {
  return Object.fromEntries(Object.entries(fields).filter(([key]) => !["contractId", "referenceCode", "note"].includes(key)));
}

export function invoiceFieldErrors(fields: InvoiceDraftInput, post: boolean, customerTaxCode?: string | null): InvoiceFieldErrors {
  const errors: InvoiceFieldErrors = {};
  const draft = invoiceDraftInputSchema.safeParse(fields);
  const document = post ? invoiceDocumentInputSchema.safeParse(invoiceDocumentFields(fields)) : null;
  for (const result of [draft, document]) {
    if (!result || result.success) continue;
    for (const [key, message] of Object.entries(invoiceZodFieldErrors(result.error))) if (!errors[key as keyof InvoiceDraftInput]) errors[key as keyof InvoiceDraftInput] = message;
  }
  if (post && fields.customerId && !/^(?:\d{10}|\d{12}|\d{10}-?\d{3})$/.test(customerTaxCode ?? "")) errors.customerId = "MST/CCCD khách hàng phải có 10, 12 hoặc 13 chữ số (Thông tư 90/2026/TT-BTC). Bổ sung trong hồ sơ khách hàng.";
  return errors;
}
