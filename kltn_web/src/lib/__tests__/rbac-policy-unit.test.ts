import { beforeEach, expect, it, vi } from "vitest";
import { getUserEffectivePermissions, invalidateRbacCache, requirePermission } from "../rbac";
import { prisma } from "../db";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS_REGISTRY } from "../permissions-registry";
import nonCoreBaseline from "./non-core-permissions-baseline.json";

vi.mock("../db", () => ({ prisma: {
  user: { findUnique: vi.fn() }, userRole: { findMany: vi.fn() },
  customRole: { findMany: vi.fn() }, userPermissionOverride: { findMany: vi.fn() },
} }));

beforeEach(() => {
  vi.clearAllMocks();
  invalidateRbacCache();
  vi.mocked(prisma.user.findUnique).mockResolvedValue({ role: "ACCOUNTANT", active: true, deletedAt: null } as never);
  vi.mocked(prisma.userRole.findMany).mockResolvedValue([{ roleCode: "TEAM_LEAD" }] as never);
  vi.mocked(prisma.customRole.findMany).mockResolvedValue([
    { code: "ACCOUNTANT", permissions: [] },
    { code: "TEAM_LEAD", permissions: [{ permission: "tasks.delete" }, { permission: "sales.configure" }] },
    { code: "CEO", permissions: [{ permission: "sales.view" }] },
  ] as never);
  vi.mocked(prisma.userPermissionOverride.findMany).mockResolvedValue([]);
});

it("uses the current DB role instead of a stale CEO session", async () => {
  await expect(requirePermission("u", "CEO", "contracts.activate")).rejects.toThrow("contracts.activate");
});
it("supports a custom group and immediate per-user denial", async () => {
  await expect(requirePermission("u", "ACCOUNTANT", "tasks.delete")).resolves.toBeUndefined();
  vi.mocked(prisma.userPermissionOverride.findMany).mockResolvedValue([{ permission: "tasks.delete", effect: "DENY" }] as never);
  await expect(requirePermission("u", "ACCOUNTANT", "tasks.delete")).rejects.toThrow("tasks.delete");
});
it("applies legacy DENY after canonical ALLOW regardless of storage order", async () => {
  vi.mocked(prisma.userPermissionOverride.findMany).mockResolvedValue([
    { permission: "sales.configure", effect: "DENY" },
    { permission: "services.manage", effect: "ALLOW" },
  ] as never);
  expect(await getUserEffectivePermissions("u")).not.toContain("services.manage");
});
it("keeps a CEO fully authorized even when stored CEO permissions predate the new registry", async () => {
  vi.mocked(prisma.userRole.findMany).mockResolvedValue([{ roleCode: "CEO" }] as never);
  expect(await getUserEffectivePermissions("u")).toContain("contracts.activate");
  expect(await getUserEffectivePermissions("u")).toContain("tasks.delete");
});

it("grants audit to a secondary CEO on older data", async () => {
  vi.mocked(prisma.userRole.findMany).mockResolvedValue([{ roleCode: "CEO" }] as never);
  expect(await getUserEffectivePermissions("u")).toContain("admin.audit.view");
});

it("requires an explicit audit exception for other roles", async () => {
  vi.mocked(prisma.customRole.findMany).mockResolvedValue([
    { code: "MANAGER", permissions: [{ permission: "admin.view" }, { permission: "admin.audit.view" }] },
  ] as never);
  expect(await getUserEffectivePermissions("u", "MANAGER")).not.toContain("admin.audit.view");
  vi.mocked(prisma.userPermissionOverride.findMany).mockResolvedValue([{ permission: "admin.audit.view", effect: "ALLOW" }] as never);
  expect(await getUserEffectivePermissions("u", "MANAGER")).toContain("admin.audit.view");
  vi.mocked(prisma.userPermissionOverride.findMany).mockResolvedValue([{ permission: "admin.audit.view", effect: "DENY" }] as never);
  expect(await getUserEffectivePermissions("u", "MANAGER")).not.toContain("admin.audit.view");
});

it.each(Object.keys(nonCoreBaseline) as (keyof typeof nonCoreBaseline)[])("preserves every non-core default permission for %s", role => {
  const outsideScope = (key: string) => !/^(sales|crm|contracts|tasks|services)\./.test(key);
  expect(DEFAULT_ROLE_PERMISSIONS[role].filter(outsideScope).sort()).toEqual(nonCoreBaseline[role]);
  expect(PERMISSIONS_REGISTRY.map(p => p.key).filter(outsideScope).sort()).toEqual(nonCoreBaseline.CEO);
});

it("preserves the caller-role contract for an unrelated module", async () => {
  await expect(requirePermission("u", "CEO", "sales.view")).rejects.toThrow();
  expect(prisma.user.findUnique).toHaveBeenCalled();
  vi.mocked(prisma.user.findUnique).mockClear();
  // Stored CEO permissions intentionally contain no Finance permission.
  await expect(requirePermission("u", "CEO", "finance.payment")).rejects.toThrow("finance.payment");
  expect(prisma.user.findUnique).not.toHaveBeenCalled();
});

it("adds new core CEO permissions without expanding unrelated stored permissions", async () => {
  vi.mocked(prisma.userRole.findMany).mockResolvedValue([{ roleCode: "CEO" }] as never);
  const permissions = await getUserEffectivePermissions("u");
  expect(permissions).toContain("contracts.activate");
  expect(permissions).not.toContain("finance.payment");
  expect(permissions).not.toContain("settings.roles");
});
