import "server-only";
import type { Prisma } from "@prisma/client";
import { ValidationError } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { documentEnd, documentStart, effectiveContractDocuments } from "./lifecycle";

type ContractWithItems = Prisma.ContractGetPayload<{ include: { items: true } }>;
export const UNCOVERED_SERVICE_REASON = "Tạm dừng do không có hợp đồng/phụ lục hiệu lực cho dịch vụ";

export function serviceContractCoverage(contracts: ContractWithItems[], at: Date) {
  const documents = effectiveContractDocuments(contracts.filter((contract) =>
    contract.docType !== "HOP_DONG" || !!documentStart(contract)), at);
  const items = documents.flatMap((contract) => contract.items.flatMap((item) => item.serviceCatalogId
    ? [{ contract, item, serviceCatalogId: item.serviceCatalogId }] : []));
  return { documents, items, catalogIds: new Set(items.map((entry) => entry.serviceCatalogId)) };
}

export async function loadServiceContractCoverage(db: Prisma.TransactionClient, customerId: string, at = new Date()) {
  const contracts = await db.contract.findMany({
    where: { customerId, status: "ACTIVE", deletedAt: null },
    include: { items: true },
  });
  return serviceContractCoverage(contracts, at);
}

export type ServiceContractCoverage = ReturnType<typeof serviceContractCoverage>;

export function assertServicesCovered(coverage: ServiceContractCoverage, services: { serviceCatalogId: string; name: string }[]) {
  const missing = services.filter((service) => !coverage.catalogIds.has(service.serviceCatalogId));
  if (missing.length) throw new ValidationError(
    `Không thể kích hoạt hoặc sinh việc: dịch vụ ${missing.map((service) => `“${service.name}”`).join(", ")} chưa nằm trong hợp đồng/phụ lục đang có hiệu lực. Kiểm tra hợp đồng và thời hạn cung ứng.`,
  );
}

export async function linkCoveredService(
  db: Prisma.TransactionClient,
  service: { id: string; serviceCatalogId: string },
  coverage: ServiceContractCoverage,
  actorId: string | null,
) {
  for (const { contract, item } of coverage.items.filter((entry) => entry.serviceCatalogId === service.serviceCatalogId)) {
    const existing = await db.customerServiceContractLink.findFirst({
      where: { customerServiceId: service.id, contractId: contract.id, contractServiceItemId: item.id },
      select: { id: true },
    });
    const data = { status: "ACTIVE" as const, startDate: documentStart(contract), endDate: documentEnd(contract) };
    if (existing) await db.customerServiceContractLink.update({ where: { id: existing.id }, data });
    else await db.customerServiceContractLink.create({ data: {
      ...data, customerServiceId: service.id, contractId: contract.id, contractServiceItemId: item.id, createdById: actorId,
    } });
  }
}

export async function suspendUncoveredService(db: Prisma.TransactionClient, id: string, actorId: string | null, at: Date) {
  const changed = await db.customerService.updateMany({ where: { id, status: "ACTIVE" }, data: {
    status: "PAUSED", active: false, statusEffectiveAt: at, statusUpdatedById: actorId, statusReason: UNCOVERED_SERVICE_REASON,
  } });
  if (changed.count) await audit({ userId: actorId, action: "customer_service.status", entityType: "CustomerService", entityId: id,
    detail: `ACTIVE → PAUSED; ${UNCOVERED_SERVICE_REASON}` }, db);
  return changed.count;
}
