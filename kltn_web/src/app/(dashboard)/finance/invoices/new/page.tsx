import { getInvoiceWorkspaceAction } from "@/modules/finance/invoice-workspace-actions";
import { financePeriodSchema } from "@/modules/finance/report-period";
import { InvoiceWorkspace } from "../../components/InvoiceWorkspace";

export const metadata = { title: "Tạo hóa đơn nháp | KLTN" };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const result = await getInvoiceWorkspaceAction();
  if (!result.success) return <p role="alert" className="text-sm text-red-600">{result.error}</p>;
  const period = financePeriodSchema.safeParse((await searchParams).period);
  return <InvoiceWorkspace data={result.data} initialPeriod={period.success ? period.data : undefined} />;
}
