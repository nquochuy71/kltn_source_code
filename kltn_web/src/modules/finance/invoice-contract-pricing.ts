import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { parseInvoicePeriod, resolveRecurringInvoicePricing } from "./recurring-invoice";
import { splitVatInclusive } from "./invoice-data";
import { addInvoiceVat } from "./invoice-price";
import type { InvoiceDraftInput } from "./invoice-draft";

export type InvoiceContractOption = {
  id: string; contractId: string; label: string; description: string; netAmount: string; vatPercent: number;
};
export type InvoiceContractBlocker = { id: string; label: string; reason: string };

/** Shared by the selector and posting: never substitute a catalog price for an agreed fee. */
export async function getInvoiceContractPricing(customerId: string, period: string, db: Prisma.TransactionClient = prisma) {
  const range = parseInvoicePeriod(period);
  const contracts = await db.contract.findMany({
    where: { customerId, deletedAt: null, status: "ACTIVE", docType: "HOP_DONG", customer: { deletedAt: null } },
    include: { items: { select: { unit: true, newVatPercent: true } }, children: { include: { items: { select: { unit: true, newVatPercent: true } } }, where: { deletedAt: null, status: "ACTIVE", docType: "PHU_LUC" }, orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }] } },
    orderBy: { contractCode: "asc" },
  });
  const options: InvoiceContractOption[] = [];
  const blocked: InvoiceContractBlocker[] = [];
  for (const contract of contracts) {
    const label = contract.contractCode || "Hợp đồng dịch vụ";
    const reject = (reason: string) => blocked.push({ id: contract.id, label, reason });
    if (contract.contractType === "DINH_KY") {
      const price = resolveRecurringInvoicePricing(contract, period);
      if (!price.success) { reject(price.reason); continue; }
      options.push({ id: contract.id, contractId: contract.id, label, description: `${contract.serviceType || "Phí dịch vụ"} kỳ ${period}`, netAmount: price.net.toString(), vatPercent: price.vatPercent });
      continue;
    }
    if (contract.contractType !== "VU_VIEC") { reject("Loại hợp đồng chưa được hỗ trợ."); continue; }
    const start = contract.serviceStartAt ?? contract.effectiveAt;
    const ends = [contract.expireAt, contract.serviceEndAt, contract.terminationDate].filter((date): date is Date => Boolean(date));
    if (!start || start > range.end || ends.some(date => date < range.start)) { reject("Hợp đồng chưa có ngày hiệu lực hoặc không có hiệu lực trong kỳ."); continue; }
    // The workspace has one line/rate; do not silently drop extra or ambiguous appendix fees.
    const effective = contract.children.filter(child => {
      const date = child.effectiveAt ?? child.signedAt;
      return date && date <= range.end && ![child.expireAt, child.serviceEndAt, child.terminationDate].some(end => end && end < range.start);
    });
    const replacements = effective.filter(child => !child.accumulateToParent).sort((a, b) => Number(b.effectiveAt ?? b.signedAt) - Number(a.effectiveAt ?? a.signedAt));
    const sameEffectiveDate = replacements.length > 1 && Number(replacements[0].effectiveAt ?? replacements[0].signedAt) === Number(replacements[1].effectiveAt ?? replacements[1].signedAt);
    if (contract.children.some(child => !child.effectiveAt && !child.signedAt) || sameEffectiveDate || effective.some(child => child.accumulateToParent)) {
      reject("Phụ lục chưa đủ thông tin hoặc có nhiều khoản phí; cần kiểm tra hợp đồng trước khi lập hóa đơn."); continue;
    }
    const pricing = replacements[0] ?? contract;
    const rate = pricing.vatPercent ?? contract.vatPercent;
    if (rate == null || ![0, 5, 8, 10].includes(rate)) { reject("Chưa cấu hình thuế suất hợp lệ trên hợp đồng."); continue; }
    if ([contract.currency, pricing.currency].some(currency => currency && currency !== "VND")) { reject("Hiện chỉ hỗ trợ hợp đồng VND."); continue; }
    if (pricing.items.some(item => item.newVatPercent != null && item.newVatPercent !== rate)) { reject("Các dòng dịch vụ có thuế suất khác nhau; cần lập chứng từ riêng theo thuế suất."); continue; }
    const net = pricing.netFee ?? (pricing.grossFee && pricing.grossFee > 0n ? splitVatInclusive(pricing.grossFee, rate).net : null);
    if (net == null || net <= 0n || net > 900_000_000_000_000n) { reject("Chưa cấu hình phí hợp lệ trên hợp đồng/phụ lục."); continue; }
    options.push({ id: contract.id, contractId: contract.id, label, description: `${contract.serviceType || "Phí dịch vụ"} kỳ ${period}`, netAmount: net.toString(), vatPercent: rate });
  }
  return { options, blocked };
}

/** Re-read the agreed source inside the posting transaction; client fields are not authority. */
export async function assertInvoiceContractPricing(input: InvoiceDraftInput, db: Prisma.TransactionClient = prisma) {
  const invalid = (path: string, message: string): never => { throw new z.ZodError([{ code: "custom", path: [path], message }]); };
  if (!input.contractId) invalid("contractId", "Vui lòng chọn hợp đồng làm căn cứ lập hóa đơn.");
  const pricing = await getInvoiceContractPricing(input.customerId, input.period, db);
  const option = pricing.options.find(item => item.contractId === input.contractId);
  if (!option) return invalid("contractId", pricing.blocked.find(item => item.id === input.contractId)?.reason ?? "Hợp đồng không thuộc khách hàng hoặc không đủ điều kiện lập hóa đơn trong kỳ.");
  const expected = addInvoiceVat(BigInt(option.netAmount), option.vatPercent);
  if ((input.netAmount !== undefined && input.netAmount !== option.netAmount) || input.amount !== expected.gross.toString() || input.vatPercent !== option.vatPercent) {
    invalid("contractId", "Giá hoặc VAT không khớp hợp đồng hiện tại. Vui lòng chọn lại hợp đồng để lấy dữ liệu mới.");
  }
  if (input.description !== option.description) invalid("contractId", "Nội dung dịch vụ không khớp hợp đồng. Vui lòng chọn lại hợp đồng.");
  return option;
}
