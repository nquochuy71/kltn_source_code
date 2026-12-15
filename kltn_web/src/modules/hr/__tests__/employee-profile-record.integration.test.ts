import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), permission: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/actor", () => ({ getActor: mocks.actor }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: mocks.permission }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});

import { getEmployeeProfileDetailAction, upsertEmployeeProfileAction } from "../actions";

const viewer = "employee-record-viewer", employee = "employee-record-staff", other = "employee-record-other";
const ids = [viewer, employee, other];
const department = "employee-record-department";
const position = "employee-record-position";
let canView = true, canEdit = false, initialized = false;

describe.skipIf(!process.env.MOBILE_AUTH_TEST_DATABASE_URL)("HR employee record page actions", () => {
  const cleanup = async () => {
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.employeeProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.position.deleteMany({ where: { id: position } });
    await prisma.department.deleteMany({ where: { id: department } });
  };
  beforeAll(async () => {
    if (!/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(process.env.MOBILE_AUTH_TEST_DATABASE_URL!).pathname)) throw new Error("Use an isolated test database");
    await cleanup();
    await prisma.department.create({ data: { id: department, code: "EMP-RECORD", name: "Synthetic HR department" } });
    await prisma.position.create({ data: { id: position, code: "EMP-RECORD-POS", name: "Synthetic employee position", departmentId: department } });
    await prisma.user.createMany({ data: ids.map((id, index) => ({ id, email: `${id}@example.invalid`, name: `Synthetic employee ${index}`, role: Role.ACCOUNTANT, passwordHash: "not-a-login-password" })) });
    await prisma.employeeProfile.createMany({ data: [
      { userId: employee, code: "EMP-RECORD-A", phone: "0900000001", idNumber: "000000000001", position: "Legacy position", employmentType: "Bán thời gian", annualLeave: 0, birthday: new Date("2000-02-03"), hireDate: new Date("2024-01-01") },
      { userId: other, code: "EMP-RECORD-B", annualLeave: 0 },
    ] });
    initialized = true;
  });
  beforeEach(async () => {
    canView = true; canEdit = false;
    mocks.actor.mockResolvedValue({ userId: viewer, role: Role.ACCOUNTANT, roles: ["ACCOUNTANT"] });
    mocks.permission.mockImplementation(async (_id: string, permission: string) => permission === "hr.view" ? canView : permission === "hr.configure" ? canEdit : false);
    mocks.revalidate.mockClear();
    await prisma.user.updateMany({ where: { id: { in: ids } }, data: { active: true, deletedAt: null, departmentId: null, positionId: null } });
    await prisma.employeeProfile.update({ where: { userId: employee }, data: { code: "EMP-RECORD-A", phone: "0900000001", address: "Synthetic private address", position: "Legacy position",
      idNumber: "000000000001", birthday: new Date("2000-02-03"), hireDate: new Date("2024-01-01"), employmentType: "Bán thời gian" } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
  });
  afterAll(async () => { try { if (initialized) await cleanup(); } finally { await prisma.$disconnect(); } });

  it("loads a single employee with view-only capability without returning account credentials", async () => {
    const result = await getEmployeeProfileDetailAction(employee);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.canEdit).toBe(false);
    expect(result.data.fields.idNumber).toEqual({ editable: false });
    expect(result.data.fields.supervisorName).toEqual({ editable: false });
    expect(result.data.employee.profile).toMatchObject({ code: "EMP-RECORD-A", idNumber: "000000000001", birthday: "2000-02-03", hireDate: "2024-01-01", position: "Legacy position", employmentType: "Bán thời gian" });
    expect(result.data.employee).not.toHaveProperty("passwordHash");
    expect(result.data.employee).not.toHaveProperty("jobTitle");
    expect(result.data.employee).not.toHaveProperty("jobTitleId");
    expect(result.data.fields).not.toHaveProperty("jobTitleId");
    expect((await upsertEmployeeProfileAction({ userId: employee, phone: "0900000002" })).success).toBe(false);
    expect((await prisma.employeeProfile.findUniqueOrThrow({ where: { userId: employee } })).phone).toBe("0900000001");
  });

  it("saves an authorized update and refreshes both HR and profile pages", async () => {
    canEdit = true;
    const result = await upsertEmployeeProfileAction({ userId: employee, departmentId: department, positionId: position, code: "EMP-RECORD-A", position: "Legacy position", employmentType: "Bán thời gian", phone: "0900000002", address: "Synthetic address" });
    expect(result.success).toBe(true);
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: employee }, include: { employeeProfile: true } });
    expect(saved.departmentId).toBe(department);
    expect(saved.positionId).toBe(position);
    expect(saved.employeeProfile).toMatchObject({ phone: "0900000002", address: "Synthetic address", position: "Legacy position", employmentType: "Bán thời gian", annualLeave: 0 });
    expect(saved.email).toBe(`${employee}@example.invalid`);
    expect(saved.role).toBe(Role.ACCOUNTANT);
    expect(await prisma.auditLog.count({ where: { userId: viewer, action: "employee.profile.upsert" } })).toBe(1);
    expect(mocks.revalidate).toHaveBeenCalledWith(`/hr/nhan-vien/${employee}`);
    expect(mocks.revalidate).toHaveBeenCalledWith(`/profile/${employee}`);
    expect(mocks.revalidate).toHaveBeenCalledWith("/profile");
  });

  it("rejects the retired job-title field without changing position or permissions", async () => {
    canEdit = true;
    const result = await upsertEmployeeProfileAction({ userId: employee, jobTitleId: "retired-title" } as never);
    expect(result.success).toBe(false);
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: employee } });
    expect(saved.role).toBe(Role.ACCOUNTANT);
    expect(saved.positionId).toBeNull();
    expect(await prisma.auditLog.count({ where: { userId: viewer, action: "employee.profile.upsert" } })).toBe(0);
  });

  it("returns only public fields without HR permission and rejects forged edit requests", async () => {
    canView = false;
    const result = await getEmployeeProfileDetailAction(employee);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.canEdit).toBe(false);
    expect(result.data.employee.profile).toMatchObject({ code: "EMP-RECORD-A", phone: "0900000001" });
    for (const field of ["birthday", "idNumber", "address", "avatarKey", "annualLeave", "leaveUsed"]) expect(result.data.employee.profile).not.toHaveProperty(field);
    for (const field of ["idNumber", "birthday", "address", "leaveApproverId"]) expect(result.data.fields).not.toHaveProperty(field);
    expect(Object.values(result.data.fields).every(field => !field?.editable)).toBe(true);
    expect(result.data.options).toEqual({ departments: [], positions: [], leaveApprovers: [] });
    expect(result.data.navigation).toEqual({ hrList: false, allocations: false });
    expect((await upsertEmployeeProfileAction({ userId: employee, idNumber: "forged", canEdit: true } as never)).success).toBe(false);
    expect((await prisma.employeeProfile.findUniqueOrThrow({ where: { userId: employee } })).idNumber).toBe("000000000001");
  });

  it("blocks unauthenticated and inactive viewers for both profile entry points", async () => {
    canView = true;
    await prisma.user.update({ where: { id: viewer }, data: { active: false } });
    expect((await getEmployeeProfileDetailAction(employee)).success).toBe(false);
    mocks.actor.mockResolvedValue(null);
    expect((await getEmployeeProfileDetailAction(employee)).success).toBe(false);
  });

  it("does not grant write access when configuration permission exists without read access", async () => {
    canView = false; canEdit = true;
    const result = await getEmployeeProfileDetailAction(employee);
    expect(result.success && result.data.canEdit).toBe(false);
    expect((await upsertEmployeeProfileAction({ userId: employee, address: "forged" })).success).toBe(false);
  });

  it("rejects readonly account fields even for an HR editor", async () => {
    canEdit = true;
    for (const extra of [{ supervisorName: "forged" }, { role: "CEO" }, { name: "forged" }]) {
      expect((await upsertEmployeeProfileAction({ userId: employee, phone: "0900000099", ...extra } as never)).success).toBe(false);
    }
    expect((await prisma.employeeProfile.findUniqueOrThrow({ where: { userId: employee } })).phone).toBe("0900000001");
    expect(await prisma.auditLog.count({ where: { userId: viewer, action: "employee.profile.upsert" } })).toBe(0);
  });

  it("keeps inactive employees available to HR while hiding them from coworkers", async () => {
    await prisma.user.update({ where: { id: employee }, data: { active: false } });
    expect((await getEmployeeProfileDetailAction(employee)).success).toBe(true);
    canView = false;
    expect((await getEmployeeProfileDetailAction(employee)).success).toBe(false);
  });

  it("does not return deleted, missing or invalid employee records", async () => {
    await prisma.user.update({ where: { id: employee }, data: { deletedAt: new Date() } });
    for (const id of [employee, "employee-record-missing", "", "a".repeat(192)]) expect((await getEmployeeProfileDetailAction(id)).success).toBe(false);
  });

  it("rechecks edit permission when saving an already opened record", async () => {
    canEdit = true;
    const opened = await getEmployeeProfileDetailAction(employee);
    expect(opened.success && opened.data.canEdit).toBe(true);
    canEdit = false;
    expect((await upsertEmployeeProfileAction({ userId: employee, phone: "0900000099" })).success).toBe(false);
    expect((await prisma.employeeProfile.findUniqueOrThrow({ where: { userId: employee } })).phone).toBe("0900000001");
  });

  it("rolls back account relations and audit when the employee code is already used", async () => {
    canEdit = true;
    const result = await upsertEmployeeProfileAction({ userId: employee, departmentId: department, code: "EMP-RECORD-B", phone: "0900000099" });
    expect(result.success).toBe(false);
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: employee }, include: { employeeProfile: true } });
    expect(saved.departmentId).toBeNull();
    expect(saved.employeeProfile).toMatchObject({ code: "EMP-RECORD-A", phone: "0900000001" });
    expect(await prisma.auditLog.count({ where: { userId: viewer, action: "employee.profile.upsert" } })).toBe(0);
  });
});
