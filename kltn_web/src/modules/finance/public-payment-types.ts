export type PublicInvoicePaymentData = {
  state: "READY" | "PAID";
  environment: "TEST";
  invoiceNumber: string;
  customerName: string;
  dueDate: string | null;
  amount: string;
  paidAmount: string;
  remaining: string;
  checkedAt: string;
  qr: { url: string; bankName: string; accountNumber: string; holderName: string; code: string } | null;
  qrUnavailable: string | null;
};
