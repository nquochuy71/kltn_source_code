import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaveTypeDefinition } from "../leave-type-defaults";

const { db } = vi.hoisted(() => ({ db: {
  user: { findFirst: vi.fn(), findMany: vi.fn() },
  department: { findMany: vi.fn() },
  leaveTypeSetting: { findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn() },
} }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/actor", () => ({ requireActor: vi.fn().mockResolvedValue({ userId: "admin", role: "CEO", roles: ["CEO"] }) }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: vi.fn().mockResolvedValue(true), getUserRoles: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { getLeaveTypeSettingsAction, getLeaveTypeSettingDetailAction } from "@/modules/timekeeping/configuration-actions";
import { getAllocationContext } from "../leave-allocation-service";
import { DEFAULT_LEAVE_TYPES } from "../leave-type-defaults";

const actor = { userId: "admin", role: "CEO", roles: ["CEO"] } as const;
let catalog: LeaveTypeDefinition[];
const type = (code: string, overrides: Partial<LeaveTypeDefinition> = {}): LeaveTypeDefinition => ({
  ...DEFAULT_LEAVE_TYPES[0], code, label: code, ...overrides,
});
const allocationContext = () => getAllocationContext({ ...actor, roles: [...actor.roles] });

describe("configured leave types shared by request and allocation forms", () => {
  beforeEach(() => {
    catalog = [];
    db.user.findFirst.mockResolvedValue({ id: "admin" });
    db.user.findMany.mockResolvedValue([]);
    db.department.findMany.mockResolvedValue([]);
    db.leaveTypeSetting.findMany.mockImplementation(async (query: { where?: { isActive?: boolean } } = {}) =>
      (query.where?.isActive ? catalog.filter(row => row.isActive) : catalog).map(row => ({ ...row, timeOffOfficer: null })));
    db.leaveTypeSetting.count.mockImplementation(async () => catalog.length);
    db.leaveTypeSetting.findUnique.mockImplementation(async ({ where }: { where: { code: string } }) => {
      const row = catalog.find(type => type.code === where.code);
      return row ? { ...row, updatedAt: new Date("2031-01-01T00:00:00.000Z") } : null;
    });
  });

  it("uses built-in defaults only before any leave types have been configured", async () => {
    const requestTypes = await getLeaveTypeSettingsAction(false);
    expect(requestTypes.success && requestTypes.data.some(row => row.code === "ANNUAL")).toBe(true);
    expect((await allocationContext()).types.map(row => row.code)).toEqual(["ANNUAL"]);
  });

  it("opens a visible default for editing only when the stored catalog is empty", async () => {
    expect(await getLeaveTypeSettingDetailAction("ANNUAL")).toMatchObject({ success: true, data: { code: "ANNUAL", version: null } });
    catalog = [type("CUSTOM_ONLY")];
    expect(await getLeaveTypeSettingDetailAction("ANNUAL")).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(await getLeaveTypeSettingDetailAction("CUSTOM_ONLY")).toMatchObject({ success: true,
      data: { code: "CUSTOM_ONLY", version: "2031-01-01T00:00:00.000Z" } });
  });

  it("keeps disabled types out of requests without restoring defaults", async () => {
    catalog = [type("ANNUAL", { isActive: false })];
    const result = await getLeaveTypeSettingsAction(false);
    expect(result).toMatchObject({ success: true, data: [] });
  });

  it("keeps disabled types out of allocations without restoring defaults", async () => {
    catalog = [type("ANNUAL", { isActive: false })];
    expect((await allocationContext()).types).toEqual([]);
  });

  it("exposes only employee approval for a configured historical officer mode", async () => {
    catalog = [type("OLD_POLICY", { approvalMode: "BOTH" as never, timeOffOfficerId: "old-officer" })];
    const result = await getLeaveTypeSettingsAction(false);
    expect(result.success && result.data[0]).toMatchObject({ approvalMode: "EMPLOYEE_APPROVER", timeOffOfficerId: null, timeOffOfficerName: null });
  });

  it("offers all active types for requests and only types requiring allocation for grants", async () => {
    catalog = [type("COMPENSATORY"), type("UNPAID", { deductAnnualLeave: false }), type("ANNUAL", { isActive: false })];
    const result = await getLeaveTypeSettingsAction(false);
    expect(result.success && result.data.map(row => row.code)).toEqual(["COMPENSATORY", "UNPAID"]);
    expect((await allocationContext()).types.map(row => row.code)).toEqual(["COMPENSATORY"]);
    const configuration = await getLeaveTypeSettingsAction(true);
    expect(configuration.success && configuration.data.map(row => row.code)).toEqual(["COMPENSATORY", "UNPAID", "ANNUAL"]);
  });
});
