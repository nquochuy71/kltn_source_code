import { beforeEach, expect, it, vi } from "vitest";
import {
  batchSaveUserPermissionOverridesAction,
  getAdminPermissionsMatrixData,
} from "../permissions-actions";
import { normalizeOverrideEntries } from "@/lib/permission-override-display";
import { prisma } from "@/lib/db";
import { hasEffectivePermission } from "@/lib/rbac";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "admin" } })),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_noStore: vi.fn(),
}));
vi.mock("@/lib/rbac", () => ({
  getCachedRolePermissions: vi.fn(async () => ({ ACCOUNTANT: ["crm.view"] })),
  hasEffectivePermission: vi.fn(async () => true),
}));
const tx = vi.hoisted(() => ({
  userPermissionOverride: { deleteMany: vi.fn(), upsert: vi.fn() },
  auditLog: { create: vi.fn() },
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findFirst: vi.fn(), findMany: vi.fn() },
    userPermissionOverride: { findMany: vi.fn() },
    $transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(hasEffectivePermission).mockResolvedValue(true);
  vi.mocked(prisma.user.findFirst).mockReset()
    .mockResolvedValueOnce({ id: "admin", role: "CEO" } as never)
    .mockResolvedValue({ id: "staff", role: "ACCOUNTANT", name: "Staff", email: "staff@example.test" } as never);
  vi.mocked(prisma.userPermissionOverride.findMany).mockResolvedValue([
    { userId: "staff", permission: "sales.configure", effect: "DENY" },
  ] as never);
  vi.mocked(prisma.user.findMany).mockResolvedValue([
    {
      id: "staff",
      role: "ACCOUNTANT",
      name: "Staff",
      email: "staff@example.test",
      userRoles: [],
      department: { name: "Kế toán" },
      jobTitle: null,
    },
  ] as never);
});

it("shows legacy exceptions on the canonical matrix cell", async () => {
  const data = await getAdminPermissionsMatrixData();
  expect(data.users[0].overrides["services.manage"]).toBe("DENY");
  expect(data.users[0].effectivePermissions).not.toContain("services.manage");
  expect(data.users[0].departmentName).toBe("Kế toán");
});
it("clears both aliases when explicitly returning the service cell to inheritance", async () => {
  expect(
    (
      await batchSaveUserPermissionOverridesAction("staff", {
        "services.manage": "INHERIT",
      })
    ).success,
  ).toBe(true);
  expect(tx.userPermissionOverride.deleteMany).toHaveBeenCalledWith({
    where: { userId: "staff", permission: "sales.configure" },
  });
  expect(tx.userPermissionOverride.deleteMany).toHaveBeenCalledWith({
    where: { userId: "staff", permission: "services.manage" },
  });
  expect(tx.auditLog.create).toHaveBeenCalled();
});
it("cannot save exceptions without the existing admin permission", async () => {
  vi.mocked(prisma.user.findFirst).mockReset().mockResolvedValue({
    id: "admin",
    role: "ACCOUNTANT",
  } as never);
  vi.mocked(hasEffectivePermission).mockResolvedValue(false);
  expect(
    (
      await batchSaveUserPermissionOverridesAction("staff", {
        "crm.view": "DENY",
      })
    ).success,
  ).toBe(false);
  expect(prisma.$transaction).not.toHaveBeenCalled();
});
it("gives legacy DENY priority without rewriting unrelated module exceptions", () => {
  expect(
    normalizeOverrideEntries([
      { permission: "sales.configure", effect: "DENY" },
      { permission: "services.manage", effect: "ALLOW" },
      { permission: "finance.payment", effect: "ALLOW" },
    ]),
  ).toEqual({ "services.manage": "DENY", "finance.payment": "ALLOW" });
});
