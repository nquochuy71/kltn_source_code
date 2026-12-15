import type { Prisma } from "@prisma/client";
import { ValidationError } from "@/lib/errors";

type Item = {
  serviceCatalogId?: string | null;
  applicablePeriod?: string | null;
  status?: string;
};

export async function assertQuoteServiceConflicts(
  tx: Prisma.TransactionClient,
  customerId: string | null,
  items: Item[],
  leadId?: string,
  confirmedWarning?: string,
) {
  const active = items.filter((item) => item.status !== "REMOVED" && item.serviceCatalogId);
  if (!active.length) return;
  const catalog = await tx.serviceCatalog.findMany({
    where: { id: { in: active.map((item) => item.serviceCatalogId!) } },
    select: { id: true, code: true, name: true, serviceType: true },
  });
  const history = customerId ? await tx.customerService.findMany({
    where: { customerId, serviceCatalogId: { in: catalog.map((service) => service.id) } },
    select: {
      serviceCatalogId: true,
      status: true,
      negotiatedPrice: true,
      contractLinks: {
        select: {
          contract: { select: { contractCode: true } },
          contractServiceItem: { select: { applicablePeriod: true } },
        },
      },
    },
  }) : [];
  const pendingContracts = customerId ? await tx.contractServiceItem.findMany({
    where: { serviceCatalogId: { in: catalog.map((service) => service.id) }, contract: { customerId, status: "DRAFT", deletedAt: null } },
    select: { serviceCatalogId: true, applicablePeriod: true },
  }) : [];
  const pendingLeads = customerId ? await tx.leadItem.findMany({
    where: {
      serviceCatalogId: { in: catalog.map((service) => service.id) },
      status: "ACTIVE",
      lead: { id: leadId ? { not: leadId } : undefined, linkedCustomerId: customerId, status: "WAITING_SIGN", deletedAt: null },
    },
    select: { serviceCatalogId: true, applicablePeriod: true },
  }) : [];
  const pending = [...pendingContracts, ...pendingLeads];
  const warnings = new Set<string>();
  const years = new Set<string>();
  for (const item of active) {
    const service = catalog.find((entry) => entry.id === item.serviceCatalogId);
    if (!service) continue;
    const existing = history.find((entry) => entry.serviceCatalogId === service.id);
    if (service.code === "KT-BCTC-QTN" || service.serviceType === "YEARLY") {
      const year = item.applicablePeriod?.trim();
      if (!year || !/^\d{4}$/.test(year)) {
        throw new ValidationError(`Chọn niên độ cho dịch vụ "${service.name}".`);
      }
      const key = `${service.id}:${year}`;
      if (years.has(key)) throw new ValidationError(`Niên độ ${year} của "${service.name}" đã có trong báo giá.`);
      years.add(key);
      const openHistory = existing && ["ACTIVE", "PENDING"].includes(existing.status);
      const periods = [
        ...pending.filter((entry) => entry.serviceCatalogId === service.id).map((entry) => entry.applicablePeriod),
        ...(openHistory ? existing.contractLinks.map((link) => link.contractServiceItem?.applicablePeriod) : []),
      ];
      if (periods.some((period) => period?.trim() === year)) {
        throw new ValidationError(`Đã có dịch vụ "${service.name}" cho năm tài chính ${year} đang xử lý.`);
      }
      if ((openHistory && !existing.contractLinks.length) || periods.some((period) => !/^\d{4}$/.test(period?.trim() ?? ""))) {
        warnings.add(`Dịch vụ "${service.name}" có hồ sơ đang xử lý thiếu niên độ.`);
      }
    } else if (service.serviceType === "RECURRING" && existing?.status === "ACTIVE") {
      const contract = existing.contractLinks.find((link) => link.contract.contractCode)?.contract.contractCode;
      const price = existing.negotiatedPrice?.toLocaleString("vi-VN");
      throw new ValidationError(
        `Khách hàng đang sử dụng "${service.name}"${contract ? ` (HĐ ${contract})` : ""}${price ? `, đơn giá ${price} đ` : ""}. Hãy lập phụ lục nếu cần điều chỉnh đơn giá.`,
      );
    } else if (existing?.status === "PENDING" || pending.some((entry) => entry.serviceCatalogId === service.id)) {
      warnings.add(`Dịch vụ "${service.name}" đang chờ kích hoạt hoặc đang được đàm phán.`);
    }
  }
  const warning = [...warnings].sort().join("\n");
  if (warning && warning !== confirmedWarning) throw new QuoteServiceWarning(warning);
}

export class QuoteServiceWarning extends ValidationError {}
