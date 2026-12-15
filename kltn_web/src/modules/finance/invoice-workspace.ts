import type { getInvoiceWorkspaceAction } from "./invoice-workspace-actions";
import { invoiceDraftSnapshotSchema, type InvoiceDraftInput } from "./invoice-draft";
import { invoiceDataSnapshotSchema, splitVatInclusive } from "./invoice-data";
import { addInvoiceVat } from "./invoice-price";

type WorkspaceResult = Extract<Awaited<ReturnType<typeof getInvoiceWorkspaceAction>>, { success: true }>["data"];
type WorkspaceInvoice = NonNullable<WorkspaceResult["invoice"]>;
export type InvoiceWorkspaceData = Omit<WorkspaceResult, "invoice"> & {
  invoice: (Omit<WorkspaceInvoice, "contract"> & { contract?: WorkspaceInvoice["contract"] }) | null;
};

function editableNet(gross: string, rate: number, savedNet?: string) {
  const net = savedNet ?? splitVatInclusive(BigInt(gross), rate).net.toString();
  return addInvoiceVat(BigInt(net), rate).gross.toString() === gross ? net : undefined;
}

export function initialInvoiceFields(data: InvoiceWorkspaceData, invoiceId: string, period?: string): InvoiceDraftInput {
  const invoice = data.invoice;
  const storedDraft = invoiceDraftSnapshotSchema.safeParse(invoice?.vatDemo?.snapshot);
  if (invoice?.status === "DRAFT" && storedDraft.success) return { ...storedDraft.data.fields, invoiceId, customerId: invoice.customerId, netAmount: storedDraft.data.fields.netAmount ?? editableNet(storedDraft.data.fields.amount, storedDraft.data.fields.vatPercent) };
  const saved = invoiceDataSnapshotSchema.safeParse(invoice?.vatDemo?.snapshot);
  const snapshot = saved.success ? saved.data : null;
  const issueDate = invoice?.issueDate ?? data.today;
  const feePeriod = invoice?.period ?? period ?? (issueDate || data.today).slice(0, 7);
  const dueDate = issueDate ? new Date(`${issueDate}T00:00:00Z`) : null;
  dueDate?.setUTCDate(dueDate.getUTCDate() + 15);
  return {
    invoiceId, customerId: invoice?.customerId ?? "",
    sellerName: snapshot?.seller.name ?? data.company?.name ?? "",
    sellerTaxCode: snapshot?.seller.taxCode ?? "", sellerAddress: snapshot?.seller.address ?? data.company?.address ?? "",
    sellerPhone: snapshot?.seller.phone ?? data.company?.phone ?? "", sellerBankAccount: snapshot?.seller.bankAccount ?? "",
    buyerAddress: snapshot?.buyer.address ?? invoice?.customer.address ?? "",
    description: snapshot?.description ?? (invoice?.contract?.serviceType && invoice.period ? `${invoice.contract.serviceType.trim()} kỳ ${invoice.period}` : invoice ? `Phí dịch vụ kế toán kỳ ${feePeriod}` : ""),
    issueDate, dueDate: invoice?.dueDate ?? dueDate?.toISOString().slice(0, 10) ?? "", period: feePeriod,
    ...(snapshot?.taxInvoiceDate !== undefined ? { taxInvoiceDate: snapshot.taxInvoiceDate } : {}),
    amount: invoice?.amount ?? "", vatPercent: invoice?.vatPercent ?? 8,
    netAmount: invoice?.amount ? editableNet(invoice.amount, invoice.vatPercent ?? 8, snapshot?.net) : "",
    contractId: invoice?.contractId ?? undefined,
    paymentMethod: snapshot?.paymentMethod ?? "TM/CK", note: invoice?.note ?? "", referenceCode: invoice?.referenceCode ?? "",
  };
}

/** On-screen financial totals, not a printable/published VAT invoice. */
export function invoiceAmounts(fields: InvoiceDraftInput) {
  try {
    if (fields.amount && !/^\d+$/.test(fields.amount)) return null;
    if (fields.netAmount !== undefined && fields.netAmount && !/^\d+$/.test(fields.netAmount)) return null;
    const amounts = fields.netAmount !== undefined ? addInvoiceVat(BigInt(fields.netAmount || "0"), fields.vatPercent) : !fields.amount ? { net: 0n, vat: 0n, gross: 0n } : splitVatInclusive(BigInt(fields.amount), fields.vatPercent);
    return { vatPercent: fields.vatPercent, net: amounts.net.toString(), vat: amounts.vat.toString(), gross: amounts.gross.toString() };
  } catch { return null; }
}
