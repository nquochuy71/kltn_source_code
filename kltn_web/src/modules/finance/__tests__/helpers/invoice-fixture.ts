import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { invoiceBusinessDate } from "../../invoice-workflow";
import { saveInvoiceDocument } from "../../invoice-workflow-service";

export async function createFinanceTestActor() {
  return prisma.user.create({ data: { email: `finance-test-${randomUUID()}@example.invalid`, name: "Finance test actor", passwordHash: "test-only-no-valid-password", role: "FINANCE" } });
}

export async function confirmTestInvoice(invoiceId: string, actorId: string) {
  const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  if (!invoice.issueDate) throw new Error("Test fixture needs an explicit invoice date before confirmation");
  return saveInvoiceDocument({
    invoiceId, sellerName: "Công ty minh họa", sellerTaxCode: "0300000000", sellerAddress: "Địa chỉ minh họa",
    buyerAddress: "Địa chỉ khách minh họa", description: "Dịch vụ minh họa", paymentMethod: "CK",
    issueDate: invoiceBusinessDate(invoice.issueDate), dueDate: invoiceBusinessDate(invoice.dueDate ?? invoice.issueDate),
    amount: invoice.amount.toString(), vatPercent: invoice.vatPercent ?? 8, period: invoice.period ?? invoiceBusinessDate(invoice.issueDate).slice(0, 7),
  }, actorId, true);
}
