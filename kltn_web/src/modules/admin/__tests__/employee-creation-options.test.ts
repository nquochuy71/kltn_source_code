import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), permission: vi.fn(), users: vi.fn(), departments: vi.fn(), positions: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_noStore: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "operator" } })) }));
vi.mock("@/lib/db", () => ({ prisma: {
  user: { findFirst: mocks.actor, findMany: mocks.users },
  department: { findMany: mocks.departments }, position: { findMany: mocks.positions },
} }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: mocks.permission, invalidateRbacCache: vi.fn(), willCauseSupervisorCycle: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
import { getEmployeeCreationOptionsAction } from "../user-actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue({ id: "operator", role: "HR" });
  mocks.users.mockResolvedValue([{ id: "manager", name: "Quản lý", email: "manager@example.test", role: "MANAGER" }]);
  mocks.departments.mockResolvedValue([{ id: "hr", name: "Nhân sự", code: "HR" }]);
  mocks.positions.mockResolvedValue([]);
});
describe("employee creation options", () => {
  it("does not load organization options for an inactive operator", async () => {
    mocks.actor.mockResolvedValue(null);
    expect(await getEmployeeCreationOptionsAction()).toMatchObject({ success: false });
    expect(mocks.users).not.toHaveBeenCalled();
  });
  it("requires permission-group management in addition to HR viewing", async () => {
    mocks.permission.mockImplementation(async (_id, key) => key === "hr.view");
    expect(await getEmployeeCreationOptionsAction()).toMatchObject({ success: false, error: expect.stringContaining("quyền quản lý nhóm") });
    expect(mocks.departments).not.toHaveBeenCalled();
    expect(mocks.users).not.toHaveBeenCalled();
  });
  it("returns only the supervisor identity fields for an authorized operator", async () => {
    mocks.permission.mockImplementation(async (_id, key) => ["hr.view", "settings.roles"].includes(key));
    expect(await getEmployeeCreationOptionsAction()).toMatchObject({ success: true, data: { departments: [{ id: "hr" }] } });
    expect(mocks.users).toHaveBeenCalledWith({
      where: { active: true, deletedAt: null },
      select: { id: true, name: true, email: true, role: true }, orderBy: { name: "asc" },
    });
  });
});
