import "server-only";
import type { Customer, Lead, Prisma } from "@prisma/client";
import { ValidationError } from "@/lib/errors";
import { readVietnameseMoney } from "@/lib/money-words";
import { extractCompanyShortName, generateContractCode } from "@/modules/contract/contract-code";
import { contractTotals } from "@/modules/contract/totals";
import type { ConversionQuote } from "./lib/conversion-quote";

const units = { THANG: "Tháng", QUY: "Quý", NAM: "Năm", VU_VIEC: "Lần" } as const;

export async function createLeadContractDraft(
  tx: Prisma.TransactionClient, lead: Lead, customer: Customer, quote: ConversionQuote, actorId: string,
) {
  if (![0, 8, 10].includes(quote.vatPercent)) {
    throw new ValidationError("Thuế suất báo giá chưa được hỗ trợ trên hợp đồng. Hãy kiểm tra VAT trước khi chốt.");
  }
  const pricing = contractTotals(BigInt(quote.subtotal), quote.vatPercent, quote.discountPercent);
  const recurring = quote.items.filter((item) => item.billingCycle !== "VU_VIEC");
  const cycles = new Set(recurring.map((item) => item.billingCycle));
  const billingCycle = cycles.size === 1 ? recurring[0].billingCycle : null;
  const recurringNetFee = billingCycle ? contractTotals(
    recurring.reduce((total, item) => total + BigInt(item.unitPrice), 0n), 0, quote.discountPercent,
  ).netFee : null;
  const company = await tx.companyProfile.findFirst({ select: { name: true } });
  const shortName = extractCompanyShortName(company?.name);
  let index = await tx.contract.count({ where: { customerId: customer.id, docType: "HOP_DONG" } }) + 1;
  let code = generateContractCode(shortName, customer.fileCode, index);
  while (await tx.contract.findFirst({ where: { customerId: customer.id, contractCode: code }, select: { id: true } })) {
    code = generateContractCode(shortName, customer.fileCode, ++index);
  }
  const draft = await tx.contract.create({ data: {
    sourceLeadId: lead.id, customerId: customer.id, status: "DRAFT", docType: "HOP_DONG",
    contractCode: code, contractType: recurring.length ? "DINH_KY" : "VU_VIEC",
    templateKind: recurring.length ? "company" : "oneoff", billingCycle, recurringNetFee,
    vatPercent: quote.vatPercent, discountPercent: quote.discountPercent,
    netFee: pricing.netFee, vatFee: pricing.vatFee, grossFee: pricing.grossFee,
    amountInWords: readVietnameseMoney(pricing.grossFee), currency: "VND", paymentTerms: quote.paymentTerms,
    customerRep: customer.legalRepName, customerRepTitle: customer.legalRepTitle, partyAPhone: lead.contactPhone,
    dhpEntity: "ke-toan",
    // Receiving a dossier does not establish the signing/effective/service dates of the agreement.
    signedAt: null, effectiveAt: null, serviceStartAt: null,
    note: `Hợp đồng nháp từ cơ hội: ${lead.title}`,
    customFields: { sourceQuote: { leadId: lead.id, quoteHash: quote.quoteHash, updatedAt: quote.updatedAt,
      firstTaxPeriod: lead.firstTaxPeriod, subtotal: quote.subtotal, discountPercent: quote.discountPercent,
      vatPercent: quote.vatPercent, grandTotal: quote.grandTotal, paymentTerms: quote.paymentTerms, items: quote.items } },
    items: { create: quote.items.map((item, order) => ({
      order, serviceCatalogId: item.serviceCatalogId, name: item.name,
      unit: units[item.billingCycle], period: String(item.quantity), unitPrice: BigInt(item.unitPrice),
      amount: BigInt(item.amount), newVatPercent: quote.vatPercent, applicablePeriod: item.applicablePeriod || null,
      scopeIncluded: item.scopeIncluded || null, scopeExcluded: item.scopeExcluded || null,
      documentVolume: item.documentVolume || null,
    })) },
  }, include: { items: { orderBy: { order: "asc" } } } });
  await tx.auditLog.create({ data: { userId: actorId, action: "contract.create", entityType: "Contract", entityId: draft.id,
    detail: JSON.stringify({ sourceLeadId: lead.id, quoteHash: quote.quoteHash, customerId: customer.id,
      code, status: "DRAFT", grossFee: pricing.grossFee.toString() }) } });
  return draft;
}
