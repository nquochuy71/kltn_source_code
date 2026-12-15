import type { LeadItem, Prisma } from "@prisma/client";
import { isDeepStrictEqual } from "node:util";

type Item = Omit<LeadItem, "id" | "createdAt" | "leadId">;

function itemSnapshot(item: Prisma.LeadItemCreateManyInput): Item {
  return {
    serviceCatalogId: item.serviceCatalogId ?? null,
    serviceName: item.serviceName,
    quantity: item.quantity ?? 1,
    unitPrice: BigInt(item.unitPrice ?? 0),
    amount: BigInt(item.amount ?? 0),
    note: item.note ?? null,
    billingType: item.billingType === undefined ? "ONEOFF" : item.billingType,
    discountPercent: item.discountPercent === undefined ? 0 : item.discountPercent,
    vatPercent: item.vatPercent === undefined ? 0 : item.vatPercent,
    scopeIncluded: item.scopeIncluded ?? null,
    scopeExcluded: item.scopeExcluded ?? null,
    applicablePeriod: item.applicablePeriod ?? null,
    documentVolume: item.documentVolume ?? null,
    status: item.status ?? "ACTIVE",
    cancelReason: item.cancelReason ?? null,
    cancelledAt: item.cancelledAt ? new Date(item.cancelledAt) : null,
    cancelledById: item.cancelledById ?? null,
  };
}

export function sameLeadItems(previous: LeadItem[], next: Prisma.LeadItemCreateManyInput[]) {
  if (previous.length !== next.length) return false;
  const unmatched = previous.map(itemSnapshot);
  for (const item of next) {
    const snapshot = itemSnapshot(item);
    const match = unmatched.findIndex((existing) => isDeepStrictEqual(existing, snapshot));
    if (match === -1) return false;
    unmatched.splice(match, 1);
  }
  return true;
}
