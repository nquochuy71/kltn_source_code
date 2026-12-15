import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { audit, auditAuth, trustedAuditIp } from "@/lib/audit";
import { formatAuditLogForDisplay } from "@/lib/audit-catalog";
import { buildAuditWhere, parseAuditFilters } from "@/modules/admin/audit-log-query";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { auditLog: { create } } }));

beforeEach(() => create.mockReset());

describe("audit", () => {
  it.each([
    ["contract.status", "DRAFT → ACTIVE"],
    ["finance.invoice.createDraft", '{"source":"contract"}'],
    ["customer.pause.reminder", "occurrence"],
  ])("preserves the stored detail contract for %s", async (action, detail) => {
    await audit({ action, entityType: "Fixture", detail });
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ action, detail }) });
  });

  it("writes through the supplied transaction and propagates persistence errors", async () => {
    const txCreate = vi.fn().mockRejectedValue(new Error("audit unavailable"));
    const tx = { auditLog: { create: txCreate } } as unknown as Prisma.TransactionClient;
    await expect(audit({ action: "org.department.delete", entityType: "Department" }, tx)).rejects.toThrow("audit unavailable");
    expect(create).not.toHaveBeenCalled();
    create.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(audit({ action: "fixture", entityType: "Fixture" })).rejects.toThrow("audit unavailable");
  });

  it("serializes bounded allowlisted metadata and hides historical AI arguments", async () => {
    await audit({
      action: "trash.record.restore", entityType: "Task",
      detail: { summary: "sensitive raw text", meta: { count: 42, ids: Array(42).fill("x".repeat(200)), token: "secret" } },
    });
    const detail = create.mock.calls[0][0].data.detail as string;
    const { meta } = JSON.parse(detail);
    expect(meta.count).toBe(42);
    expect(meta.ids).toHaveLength(20);
    expect(meta.ids[0]).toHaveLength(80);
    expect(detail).not.toContain("secret");
    expect(detail).not.toContain("sensitive raw text");
    expect(formatAuditLogForDisplay({ action: "ai.tool.read", detail: '{"args":{"notes":"secret"}}' }))
      .toMatchObject({ kind: "TELEMETRY", metadata: {} });
  });

  it("retains the auth result if audit fails and ignores IP headers without trusted ingress", async () => {
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubEnv("AUDIT_TRUSTED_IP_HEADER", "");
    try {
      create.mockRejectedValueOnce(new Error("raw database failure"));
      await expect(auditAuth("mobile", "failed", { reason: "INVALID_CREDENTIALS" })).resolves.toBeUndefined();
      expect(diagnostic).toHaveBeenCalledWith(expect.any(String), "auth.login.failed", "mobile");
      expect(trustedAuditIp(new Headers({ "x-forwarded-for": "192.0.2.4" }))).toBeNull();
    } finally {
      vi.unstubAllEnvs();
      diagnostic.mockRestore();
    }
  });
});

describe("audit filters", () => {
  it("defaults to non-telemetry while keeping exact AI finance classification", () => {
    const filters = parseAuditFilters({ kind: ["ALL"], pageSize: "1000", page: "0" });
    expect(filters).toMatchObject({ kind: "NON_TELEMETRY", pageSize: 10, page: 1 });
    const where = JSON.stringify(buildAuditWhere(filters));
    expect(where).toContain('"NOT"');
    expect(where).toContain("ai.tool.");
    expect(where).not.toContain("ai.finance.dunning_draft_generated");
    expect(formatAuditLogForDisplay({ action: "ai.finance.dunning_draft_generated", detail: null }))
      .toMatchObject({ kind: "BUSINESS", module: "FINANCE" });
  });

  it("classifies AI telemetry, confirmed business mutations, and unknown actions consistently", () => {
    const tool = formatAuditLogForDisplay({
      action: "ai.tool.update", detail: '{"domain":"sales","outcome":"success","args":{"any":"secret"}}',
    });
    expect(tool).toMatchObject({ module: "AI", kind: "TELEMETRY", metadata: { domain: "sales", outcome: "success" } });
    expect(tool.metadata).not.toHaveProperty("args");
    expect(formatAuditLogForDisplay({ action: "ai.dashboard.update", detail: null }).kind).toBe("BUSINESS");
    expect(formatAuditLogForDisplay({ action: "ai.settings.update", detail: null }).kind).toBe("SECURITY");
    expect(formatAuditLogForDisplay({ action: "unregistered.key", detail: "private" }))
      .toMatchObject({ module: "SYSTEM", kind: "BUSINESS", metadata: {} });
  });

  it("uses Vietnamese date boundaries and escapes LIKE wildcards", () => {
    const filters = parseAuditFilters({ from: "2026-11-08", to: "2026-11-08", q: "a_b%", userId: "__NO_ACTOR__" });
    const where = buildAuditWhere(filters);
    expect(where.userId).toBeNull();
    expect(where.createdAt).toEqual({
      gte: new Date("2026-11-07T17:00:00.000Z"),
      lt: new Date("2026-11-08T17:00:00.000Z"),
    });
    expect(where.AND).toContainEqual(expect.objectContaining({
      OR: expect.arrayContaining([{ action: { contains: "a\\_b\\%", mode: "insensitive" } }]),
    }));
  });
});
