import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireLeadAccess, requireLeadAssignment, leadScope } from "../access";
import { DEFAULT_ROLE_PERMISSIONS, normalizeStoredRolePermissions, PERMISSIONS_REGISTRY } from "@/lib/permissions-registry";
import { prisma } from "@/lib/db";
import { requirePermission, hasEffectivePermission, getSubordinateUserIds } from "@/lib/rbac";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { lead: { findFirst: vi.fn() } } }));
vi.mock("@/lib/rbac", () => ({ requirePermission: vi.fn(), hasEffectivePermission: vi.fn(), getSubordinateUserIds: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePermission).mockResolvedValue(undefined);
  vi.mocked(hasEffectivePermission).mockResolvedValue(false);
  vi.mocked(getSubordinateUserIds).mockResolvedValue(["child"]);
});

describe("RBAC hardening", () => {
  it.each(["sales.create", "sales.edit", "sales.delete", "sales.quote", "sales.convert"])("denies %s before reading the lead", async permission => {
    vi.mocked(requirePermission).mockRejectedValue(new Error("Forbidden"));
    await expect(requireLeadAccess("u", "SALES", permission, "lead")).rejects.toThrow("Forbidden");
    expect(prisma.lead.findFirst).not.toHaveBeenCalled();
  });
  it("restricts a custom group to self and descendants", async () => {
    expect(await leadScope("u", "ACCOUNTANT")).toEqual({ deletedAt: null, assigneeId: { in: ["u", "child"] } });
    vi.mocked(prisma.lead.findFirst).mockResolvedValue(null);
    await expect(requireLeadAccess("u", "ACCOUNTANT", "sales.edit", "other")).rejects.toThrow("phạm vi");
  });
  it("view_all expands scope but does not replace functional permission", async () => {
    vi.mocked(hasEffectivePermission).mockResolvedValue(true);
    expect(await leadScope("u", "ACCOUNTANT")).toEqual({ deletedAt: null });
    vi.mocked(requirePermission).mockRejectedValue(new Error("Denied edit"));
    await expect(requireLeadAccess("u", "ACCOUNTANT", "sales.edit", "other")).rejects.toThrow("Denied edit");
  });
  it("requires assign for reassignment but permits an unchanged assignee", async () => {
    await requireLeadAssignment("u", "SALES", "u", "u");
    expect(requirePermission).not.toHaveBeenCalled();
    vi.mocked(requirePermission).mockRejectedValue(new Error("Denied assign"));
    await expect(requireLeadAssignment("u", "SALES", "other", "u")).rejects.toThrow("Denied assign");
  });
  it("keeps custom roles explicit while translating the legacy service permission", () => {
    expect(normalizeStoredRolePermissions("CUSTOM", ["sales.configure", "crm.edit_sensitive"])).toEqual(["services.manage"]);
    expect(DEFAULT_ROLE_PERMISSIONS.SALES).not.toContain("sales.delete");
    expect(DEFAULT_ROLE_PERMISSIONS.SALES).not.toContain("contracts.activate");
    expect(DEFAULT_ROLE_PERMISSIONS.ACCOUNTANT).not.toContain("crm.onboarding.verify");
    expect(DEFAULT_ROLE_PERMISSIONS.MANAGER).toContain("tasks.delete");
    const keys = PERMISSIONS_REGISTRY.map(p => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("services.sync");
  });
});
