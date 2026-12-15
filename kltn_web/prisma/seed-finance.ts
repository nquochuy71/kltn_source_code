import type { Customer, Prisma } from "@prisma/client";
import { recurringInvoiceGenerationKey, resolveRecurringInvoicePricing, type RecurringPricingContract } from "../src/modules/finance/recurring-invoice";
import { recordPaymentInTransaction } from "../src/modules/finance/service";

export async function seedContractInvoice(
  tx: Prisma.TransactionClient,
  customer: Pick<Customer, "id" | "customerType">,
  contract: RecurringPricingContract & { id: string; contractCode: string | null },
  financeId: string,
  sequence: number,
) {
  const period = "2026-10";
  const pricing = resolveRecurringInvoicePricing(contract, period);
  if (!pricing.success) throw new Error(`${contract.contractCode}: ${pricing.reason}`);

  const scenario = sequence % 5;
  const isDraft = scenario === 0;
  const issueDate = new Date("2026-10-02");
  const number = `PT-2610-${String(sequence).padStart(3, "0")}`;
  const invoice = await tx.invoice.create({
    data: {
      customerId: customer.id, customerType: customer.customerType, contractId: contract.id,
      number: isDraft ? `DRAFT-${number}` : number,
      amount: pricing.gross, vatPercent: pricing.vatPercent, period, status: isDraft ? "DRAFT" : "POSTED",
      issueDate: isDraft ? null : issueDate,
      dueDate: isDraft ? null : new Date("2026-10-15"),
      sentAt: isDraft ? null : issueDate,
      sentById: isDraft ? null : financeId,
      generationKey: recurringInvoiceGenerationKey(contract.id, period),
      note: `Phí dịch vụ ${contract.billingCycle === "QUY" ? "quý IV/2026" : "tháng 10/2026"} theo hợp đồng ${contract.contractCode}.`,
      createdAt: issueDate,
    },
  });

  if (scenario === 1 || scenario === 2) {
    const partial = scenario === 2;
    await recordPaymentInTransaction(tx, {
      customerId: customer.id, invoiceId: invoice.id, recordedById: financeId,
      paidDate: new Date(partial ? "2026-10-14" : "2026-10-09"), period,
      amount: partial ? pricing.gross / 2n : pricing.gross,
      kind: "PAYMENT", paymentChannel: sequence % 2 ? "BANK_TRANSFER" : "CASH",
      note: partial ? "Thu đợt 1 theo đối soát công nợ." : "Đã đối chiếu và thu đủ phí dịch vụ trong kỳ.",
    });
  }
}
