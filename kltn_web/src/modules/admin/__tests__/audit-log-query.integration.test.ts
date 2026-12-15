import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { parseAuditFilters, readAuditPage } from "../audit-log-query";

it("filters telemetry before counting and paging, and sends only approved detail fields", async () => {
  const entityId = randomUUID();
  const actions = ["ai.tool.read", "ai.finance.dunning_draft_generated", "service_catalog.update", "serviceXcatalog.update"];
  const createdAt = new Date();
  await prisma.auditLog.createMany({
    data: actions.map((action, index) => ({
      id: entityId + "-" + index, entityType: "AuditQueryTest", entityId, action, createdAt,
      detail: '{"args":{"payload":"fixture-secret"}}',
    })),
  });
  try {
    const first = await readAuditPage(parseAuditFilters({ q: entityId, pageSize: "1" }));
    const second = await readAuditPage(parseAuditFilters({ q: entityId, pageSize: "1", page: "2" }));
    expect(first.total).toBe(3);
    expect(second.total).toBe(3);
    expect(first.logs.map((log) => log.action)).toEqual(["serviceXcatalog.update"]);
    expect(second.logs.map((log) => log.action)).toEqual(["service_catalog.update"]);

    const services = await readAuditPage(parseAuditFilters({ q: entityId, module: "SERVICES" }));
    expect(services.logs.map((log) => log.action)).toEqual(["service_catalog.update"]);

    const telemetry = await readAuditPage(parseAuditFilters({ q: entityId, kind: "TELEMETRY" }));
    expect(telemetry.logs.map((log) => log.action)).toEqual(["ai.tool.read"]);
    expect(JSON.stringify(telemetry.logs)).not.toContain("fixture-secret");
  } finally {
    await prisma.auditLog.deleteMany({ where: { entityType: "AuditQueryTest", entityId } });
  }
});
