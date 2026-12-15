import { createHash } from "node:crypto";
import type { Lead, LeadItem } from "@prisma/client";
import { calculateQuoteTotals } from "@/lib/sales/quote-totals";
import { inferBillingCycle, type BillingCycleType } from "./billing-cycle-helper";

type SavedQuote = Pick<Lead, "id" | "updatedAt" | "taxPeriod" | "value" | "vatPercent" | "discountPercent" | "paymentTerms">
  & { items: LeadItem[] };

export type ConversionQuote = ReturnType<typeof buildConversionQuote>;

// The saved quotation takes precedence over guesses based on a service name or tax period.
function savedBillingCycle(item: LeadItem, taxPeriod: string | null): BillingCycleType {
  switch (item.billingType) {
    case "DINH_KY_THANG": return "THANG";
    case "DINH_KY_QUY": return "QUY";
    case "DINH_KY_NAM": return "NAM";
    case "ONEOFF":
    case "VU_VIEC":
    case "KHOI_TAO": return "VU_VIEC";
    default: return inferBillingCycle({ serviceName: item.serviceName, leadTaxPeriod: taxPeriod });
  }
}

export function buildConversionQuote(lead: SavedQuote) {
  const items = lead.items.filter((item) => item.status !== "REMOVED").map((item) => ({
    id: item.id,
    serviceCatalogId: item.serviceCatalogId,
    name: item.serviceName,
    quantity: item.quantity,
    unitPrice: Number(item.unitPrice),
    amount: Number(item.amount),
    billingCycle: savedBillingCycle(item, lead.taxPeriod),
    scopeIncluded: item.scopeIncluded ?? "",
    scopeExcluded: item.scopeExcluded ?? "",
    applicablePeriod: item.applicablePeriod ?? "",
    documentVolume: item.documentVolume ?? "",
  }));
  const vatPercent = Number(lead.vatPercent ?? 0);
  const discountPercent = Number(lead.discountPercent ?? 0);
  const subtotal = items.reduce((total, item) => total + item.amount, 0);
  const { discountAmount, vatAmount, grandTotal } = calculateQuoteTotals(subtotal, discountPercent, vatPercent);

  let issue: string | null = null;
  if (!items.length) issue = "Báo giá chưa có dịch vụ. Hãy quay lại tab Báo giá để bổ sung và lưu trước khi bàn giao.";
  else if (items.some((item) => !Number.isSafeInteger(item.quantity) || item.quantity <= 0
    || !Number.isSafeInteger(item.unitPrice) || item.unitPrice < 0
    || !Number.isSafeInteger(item.amount) || item.amount !== item.unitPrice * item.quantity)
    || !Number.isSafeInteger(subtotal) || !Number.isSafeInteger(grandTotal)
    || [vatPercent, discountPercent].some((rate) => !Number.isFinite(rate) || rate < 0 || rate > 100)) {
    issue = "Số lượng, đơn giá hoặc tổng tiền báo giá không hợp lệ. Hãy kiểm tra và lưu lại trong tab Báo giá.";
  } else {
    const unlinked = items.find((item) => !item.serviceCatalogId);
    if (unlinked) issue = `Dịch vụ “${unlinked.name}” chưa liên kết danh mục. Hãy chọn dịch vụ từ danh mục trong tab Báo giá rồi lưu lại.`;
  }

  const quoteHash = createHash("sha256").update(JSON.stringify({
    leadId: lead.id, updatedAt: lead.updatedAt.toISOString(), taxPeriod: lead.taxPeriod,
    value: lead.value.toString(), vatPercent, discountPercent, paymentTerms: lead.paymentTerms,
    items: [...items].sort((a, b) => a.id.localeCompare(b.id)),
  })).digest("hex");

  return { quoteHash, updatedAt: lead.updatedAt.toISOString(), items, vatPercent, discountPercent,
    subtotal, discountAmount, vatAmount, grandTotal, paymentTerms: lead.paymentTerms ?? "", issue };
}
