import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

// Preview: node --conditions=react-server --import tsx scripts/reconcile-service-coverage.ts
// Apply: append --apply. Each customer's coverage is rechecked under the lifecycle lock.
async function main() {
  const { prisma } = await import("../src/lib/db");
  const { loadServiceContractCoverage, suspendUncoveredService } = await import("../src/modules/contract/service-coverage");
  const { lockCustomerLifecycle } = await import("../src/modules/crm/status-history");
  const apply = process.argv.includes("--apply");
  let scanned = 0, uncovered = 0, paused = 0;
  try {
    const customers = await prisma.customerService.findMany({
      where: { status: "ACTIVE", customer: { deletedAt: null } }, select: { customerId: true }, distinct: ["customerId"],
    });
    for (const { customerId } of customers) {
      await prisma.$transaction(async (tx) => {
        await lockCustomerLifecycle(tx, customerId);
        const now = new Date();
        const coverage = await loadServiceContractCoverage(tx, customerId, now);
        const services = await tx.customerService.findMany({ where: { customerId, status: "ACTIVE" }, select: { id: true, serviceCatalogId: true } });
        scanned += services.length;
        const missing = services.filter((service) => !coverage.catalogIds.has(service.serviceCatalogId));
        uncovered += missing.length;
        for (const service of missing) {
          console.info(JSON.stringify({ customerId, serviceId: service.id, action: apply ? "pause" : "would-pause" }));
          if (apply) paused += await suspendUncoveredService(tx, service.id, null, now);
        }
      });
    }
    console.info(JSON.stringify({ mode: apply ? "apply" : "preview", scanned, uncovered, paused }));
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
