import type { Prisma } from "@prisma/client";
import { inferTaxPeriodFromQuoteItems } from "./quote-tax-period";

export async function getQuoteTaxPeriod(
  db: Prisma.TransactionClient,
  items: Parameters<typeof inferTaxPeriodFromQuoteItems>[0],
) {
  const ids = [...new Set(items.flatMap((item) => item.serviceCatalogId ? [item.serviceCatalogId] : []))];
  const catalog = ids.length ? await db.serviceCatalog.findMany({
    where: { id: { in: ids } },
    select: { id: true, code: true, serviceType: true, taxPeriodType: true },
  }) : [];
  return inferTaxPeriodFromQuoteItems(items, catalog);
}
