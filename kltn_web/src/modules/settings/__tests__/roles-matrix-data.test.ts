import { beforeEach, expect, it, vi } from "vitest";
import { getRolesPermissionsData, saveRolePermissionsAction } from "../roles-actions";
import { prisma } from "@/lib/db";
import { hasEffectivePermission } from "@/lib/rbac";

vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "admin" } })) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_noStore: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ invalidateRbacCache: vi.fn(), hasEffectivePermission: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findFirst: vi.fn(), findMany: vi.fn() }, customRole: { findMany: vi.fn() }, $transaction: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: "admin", role: "CEO" } as never);
  vi.mocked(prisma.customRole.findMany).mockResolvedValue([{ code: "CUSTOM", name: "Nhóm test", isSystem: false, permissions: [] }] as never);
  vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "staff", name: "Staff", email: "staff@example.test", role: "ACCOUNTANT", userRoles: [{ roleCode: "ACCOUNTANT" }, { roleCode: "HR" }], department: { name: "Kế toán" }, position: { name: "Chuyên viên" } }] as never);
});

it("supplies department and position information for the member drawer", async () => {
  const data = await getRolesPermissionsData();
  expect(data.users[0].departmentName).toBe("Kế toán");
  expect(data.users[0].jobTitleName).toBe("Chuyên viên");
  expect(data.users[0].supplementaryRoleCodes).toEqual(["HR"]);
  expect(data.rolePermissions.CUSTOM).toEqual([]);
});
it("allows members without an assigned department or position", async () => {
  vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "staff", name: "Staff", email: "staff@example.test", role: "ACCOUNTANT", userRoles: [], department: null, position: null }] as never);
  const data = await getRolesPermissionsData();
  expect(data.users[0]).toMatchObject({ id: "staff", primaryRole: "ACCOUNTANT", supplementaryRoleCodes: [] });
  expect(data.users[0].departmentName).toBeUndefined();
  expect(data.users[0].jobTitleName).toBeUndefined();
});
it("never substitutes editable default permissions after a database read failure", async () => {
  vi.mocked(prisma.customRole.findMany).mockRejectedValue(new Error("DB unavailable"));
  const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try { await expect(getRolesPermissionsData()).rejects.toThrow("Không thể tải cấu hình nhóm quyền"); }
  finally { quiet.mockRestore(); }
});
it("keeps CEO immutable at the server boundary as well as in the matrix", async () => {
  expect((await saveRolePermissionsAction("CEO", [])).success).toBe(false);
  expect(prisma.$transaction).not.toHaveBeenCalled();
});
it("does not turn an existing role reader into a role administrator", async () => {
  vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: "admin", role: "ACCOUNTANT" } as never);
  vi.mocked(hasEffectivePermission).mockImplementation(async (_id, permission) => permission === "hr.view");
  expect((await saveRolePermissionsAction("CUSTOM", ["crm.view"])).success).toBe(false);
  expect(prisma.$transaction).not.toHaveBeenCalled();
});
