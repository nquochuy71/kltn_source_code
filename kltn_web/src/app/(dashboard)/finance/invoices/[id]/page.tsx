import { getInvoiceWorkspaceAction } from "@/modules/finance/invoice-workspace-actions";
import { InvoiceWorkspace } from "../../components/InvoiceWorkspace";

export const metadata = { title: "Hóa đơn khách hàng | KLTN" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const result = await getInvoiceWorkspaceAction((await params).id);
  if (!result.success) return <p role="alert" className="text-sm text-red-600">{result.error}</p>;
  const invoice = result.data.invoice;
  return <InvoiceWorkspace key={`${invoice?.id}:${invoice?.status}:${invoice?.paidAmount}:${JSON.stringify(invoice?.vatDemo?.snapshot)}`} data={result.data} />;
}
