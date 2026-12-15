import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getAnnualBalances, readTypeBalances } from "../leave-balances";
import { createLeaveAllocations, decideLeaveAllocation } from "../leave-allocation-service";
import { upsertEmployeeProfileAction } from "../actions";
import { getWorkCalendarConfigurationAction, saveWorkCalendarExceptionAction } from "@/modules/timekeeping/configuration-actions";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  getActor: vi.fn(),
  hasEffectivePermission: vi.fn(),
  getSubordinateUserIds: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/actor", () => ({ getActor: mocks.getActor, requireActor: mocks.getActor }));
vi.mock("@/lib/rbac", () => ({
  getUserRoles: async (_id: string, primary: string) => [primary],
  hasEffectivePermission: mocks.hasEffectivePermission,
  getSubordinateUserIds: mocks.getSubordinateUserIds,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});

import {
  createMyLeaveRequestAction,
  decideLeaveRequestAction,
  getLeaveApprovalRequestsAction,
  getMyLeaveRequestsAction,
} from "../leave-actions";

const managerId = "leave-test-manager";
const staffAId = "leave-test-staff-a";
const staffBId = "leave-test-staff-b";
const userIds = [managerId, staffAId, staffBId];
const testCalendarDate = "2030-05-14";
const testCrossYearDate = "2098-12-31";
const testLeaveTypeCode = "TEST_HALF_DAY";
const testDatabaseUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
let initialized = false;

async function clearLeaveTestData() {
  await prisma.workCalendarException.deleteMany({ where: { date: { in: [testCalendarDate, testCrossYearDate] } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { userId: { in: userIds } },
        { entityType: "LeaveRequest", detail: { contains: "leave-test" } },
      ],
    },
  });
  await prisma.leaveRequest.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.leaveAllocation.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.leaveAnnualBalance.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.leaveTypeSetting.deleteMany({ where: { code: testLeaveTypeCode } });
}

async function grantLeave(code = "ANNUAL") {
  const actor = { userId: managerId, role: Role.MANAGER, roles: ["MANAGER"] };
  const { ids } = await createLeaveAllocations(actor, {
    requestId: `leave-test-${crypto.randomUUID()}`, userIds: [staffAId], leaveTypeCode: code,
    name: "Synthetic leave action allocation", type: "REGULAR", days: 12,
    startDate: "2030-01-01", endDate: "2030-12-31", planId: null,
  });
  await decideLeaveAllocation(actor, { id: ids[0], revision: 1, status: "APPROVED" });
}

describe.skipIf(!testDatabaseUrl)("leave self-service actions", () => {
  beforeAll(async () => {
    if (!testDatabaseUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(testDatabaseUrl).pathname)) throw new Error("Use an isolated kltn_mb_auth_* database");
    await clearLeaveTestData();
    await prisma.employeeProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });

    await prisma.user.createMany({
      data: [
        { id: managerId, email: "leave.manager@test.local", name: "Leave Manager", passwordHash: "test", role: Role.MANAGER },
        { id: staffAId, email: "leave.staff.a@test.local", name: "Leave Staff A", passwordHash: "test", role: Role.SALES, supervisorId: managerId },
        { id: staffBId, email: "leave.staff.b@test.local", name: "Leave Staff B", passwordHash: "test", role: Role.ACCOUNTANT },
      ],
    });
    initialized = true;
    await prisma.employeeProfile.createMany({
      data: [
        { userId: staffAId, code: "LEAVE-A", annualLeave: 12, leaveUsed: 0 },
        { userId: staffBId, code: "LEAVE-B", annualLeave: 12, leaveUsed: 0 },
      ],
    });
  });

  beforeEach(async () => {
    await clearLeaveTestData();
    mocks.getActor.mockReset();
    mocks.hasEffectivePermission.mockReset();
    mocks.getSubordinateUserIds.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.hasEffectivePermission.mockImplementation(async (id: string) => id === managerId);
    mocks.getSubordinateUserIds.mockImplementation(async (id: string) => id === managerId ? [staffAId] : []);
    await prisma.employeeProfile.updateMany({
      where: { userId: { in: [staffAId, staffBId] } },
      data: { leaveUsed: 0 },
    });
    await prisma.user.update({ where: { id: staffAId }, data: { leaveApproverId: null } });
    await grantLeave();
  });

  afterAll(async () => {
    try {
      if (initialized) {
        await clearLeaveTestData();
        await prisma.employeeProfile.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } finally { await prisma.$disconnect(); }
  });

  it("always creates a request for the signed-in user", async () => {
    mocks.getActor.mockResolvedValue({ userId: staffAId, role: Role.SALES, roles: ["SALES"] });

    const result = await createMyLeaveRequestAction({
      userId: staffBId,
      leaveType: "ANNUAL",
      startDate: "2030-01-10",
      endDate: "2030-01-11",
      reason: "Nghỉ giải quyết việc gia đình",
    } as never);

    expect(result.success).toBe(true);
    const created = await prisma.leaveRequest.findFirst({ where: { reason: "Nghỉ giải quyết việc gia đình" } });
    expect(created?.userId).toBe(staffAId);
  });

  it("allows HR configuration to choose an authorized reviewer separately from the supervisor", async () => {
    mocks.getActor.mockResolvedValue({ userId: managerId, role: Role.MANAGER, roles: ["MANAGER"] });
    const result = await upsertEmployeeProfileAction({ userId: staffAId, leaveApproverId: managerId, annualLeave: 12 });
    expect(result.success).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: staffAId } })).leaveApproverId).toBe(managerId);
    const cleared = await upsertEmployeeProfileAction({ userId: staffAId, leaveApproverId: "", annualLeave: 12 });
    expect(cleared.success).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: staffAId } })).leaveApproverId).toBeNull();
  });

  it("excludes a multi-day calendar exception from leave days", async () => {
    await prisma.workCalendarException.create({
      data: {
        date: testCalendarDate,
        endDate: "2030-05-15",
        name: "leave-test company holiday",
        type: "COMPANY_OFF",
      },
    });
    mocks.getActor.mockResolvedValue({ userId: staffAId, role: Role.SALES, roles: ["SALES"] });

    const result = await createMyLeaveRequestAction({
      leaveType: "ANNUAL",
      startDate: "2030-05-13",
      endDate: "2030-05-15",
      reason: "leave-test calendar policy",
    });

    expect(result.success).toBe(true);
    const created = await prisma.leaveRequest.findFirst({ where: { reason: "leave-test calendar policy" } });
    expect(created?.daysCount).toBe(1);
  });

  it("rejects an overlapping calendar row instead of overwriting an existing range", async () => {
    mocks.getActor.mockResolvedValue({ userId: managerId, role: Role.MANAGER, roles: ["MANAGER"] });
    const first = await saveWorkCalendarExceptionAction({
      date: testCalendarDate, endDate: "2030-05-15", name: "leave-test holiday",
      type: "COMPANY_OFF", isPaid: true,
    });
    expect(first.success).toBe(true);
    const overlapping = await saveWorkCalendarExceptionAction({
      date: "2030-05-15", endDate: "2030-05-16", name: "leave-test duplicate",
      type: "HOLIDAY", isPaid: true,
    });
    expect(overlapping.success).toBe(false);
    expect((await prisma.workCalendarException.findMany({ where: { date: { in: [testCalendarDate, "2030-05-15"] } } })).length).toBe(1);
  });

  it("shows a range that starts in the previous year in the selected year's list", async () => {
    await prisma.workCalendarException.create({
      data: { date: testCrossYearDate, endDate: "2099-01-02", name: "leave-test year boundary", type: "HOLIDAY" },
    });
    mocks.getActor.mockResolvedValue({ userId: managerId, role: Role.MANAGER, roles: ["MANAGER"] });
    const result = await getWorkCalendarConfigurationAction(2099);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.some((row) => row.date === testCrossYearDate)).toBe(true);
  });

  it("accepts a configured custom leave type and applies its approval policy", async () => {
    await prisma.leaveTypeSetting.create({
      data: {
        code: testLeaveTypeCode,
        label: "Nghỉ nửa ngày kiểm thử",
        workCredit: 0.5,
        requiresApproval: false,
      },
    });
    mocks.getActor.mockResolvedValue({ userId: staffAId, role: Role.SALES, roles: ["SALES"] });

    const result = await createMyLeaveRequestAction({
      leaveType: testLeaveTypeCode,
      startDate: "2030-05-13",
      endDate: "2030-05-13",
      reason: "leave-test custom type",
    });

    expect(result.success).toBe(true);
    const created = await prisma.leaveRequest.findFirst({ where: { reason: "leave-test custom type" } });
    expect(created?.leaveType).toBe("OTHER");
    expect(created?.leaveTypeCode).toBe(testLeaveTypeCode);
    expect(created?.status).toBe("APPROVED");
  });

  it("preserves the two approval steps of an existing historical request", async () => {
    await prisma.leaveTypeSetting.create({ data: {
      code: testLeaveTypeCode, label: "Nghỉ phép hai bước", deductAnnualLeave: true,
      approvalMode: "BOTH", timeOffOfficerId: staffBId,
    } });
    mocks.hasEffectivePermission.mockImplementation(async (id: string) => id === managerId || id === staffBId);
    await grantLeave(testLeaveTypeCode);
    mocks.getActor.mockResolvedValue({ userId: staffAId, role: Role.SALES, roles: ["SALES"] });
    const submitted = await createMyLeaveRequestAction({
      leaveType: testLeaveTypeCode, startDate: "2030-05-13", endDate: "2030-05-13", reason: "leave-test-two-step",
    });
    expect(submitted.success).toBe(true);
    const request = await prisma.leaveRequest.findFirstOrThrow({ where: { reason: "leave-test-two-step" } });
    expect(request.status).toBe("PENDING");
    expect(request.assignedApproverId).toBe(managerId);
    expect(request.approvalMode).toBe("EMPLOYEE_APPROVER");
    await prisma.leaveRequest.update({ where: { id: request.id }, data: { approvalMode: "BOTH", timeOffOfficerId: staffBId } });

    mocks.getActor.mockResolvedValue({ userId: staffBId, role: Role.ACCOUNTANT, roles: ["ACCOUNTANT"] });
    expect((await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" })).success).toBe(false);

    mocks.getActor.mockResolvedValue({ userId: managerId, role: Role.MANAGER, roles: ["MANAGER"] });
    expect((await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" })).success).toBe(true);
    const first = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(first.status).toBe("PENDING");
    expect(first.firstApprovedById).toBe(managerId);
    expect(first.assignedApproverId).toBe(staffBId);
    expect((await getAnnualBalances(staffAId, 2030)).balance.leaveUsed).toBe(0);

    mocks.getActor.mockResolvedValue({ userId: staffBId, role: Role.ACCOUNTANT, roles: ["ACCOUNTANT"] });
    expect((await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" })).success).toBe(true);
    const final = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(final.status).toBe("APPROVED");
    expect(final.approverId).toBe(staffBId);
    const balances = await prisma.$transaction(tx => readTypeBalances(tx, staffAId, "2030-05-13"));
    expect(balances.find(row => row.code === testLeaveTypeCode)).toMatchObject({ used: 1, pending: 0, available: 11 });
    expect((await getAnnualBalances(staffAId, 2030)).balance.leaveUsed).toBe(0);
  });

  it("assigns an officer-only request to the configured reviewer rather than the supervisor", async () => {
    await prisma.leaveTypeSetting.create({ data: {
      code: testLeaveTypeCode, label: "Nghỉ người phụ trách duyệt",
      approvalMode: "TIME_OFF_OFFICER", timeOffOfficerId: staffBId,
    } });
    mocks.hasEffectivePermission.mockImplementation(async (id: string) => id === managerId || id === staffBId);
    mocks.getActor.mockResolvedValue({ userId: staffAId, role: Role.SALES, roles: ["SALES"] });
    expect((await createMyLeaveRequestAction({
      leaveType: testLeaveTypeCode, startDate: "2030-05-13", endDate: "2030-05-13", reason: "leave-test-officer-only",
    })).success).toBe(true);
    const request = await prisma.leaveRequest.findFirstOrThrow({ where: { reason: "leave-test-officer-only" } });
    expect(request).toMatchObject({ approvalMode: "TIME_OFF_OFFICER", assignedApproverId: staffBId, timeOffOfficerId: staffBId });
    mocks.getActor.mockResolvedValue({ userId: managerId, role: Role.MANAGER, roles: ["MANAGER"] });
    expect((await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" })).success).toBe(false);
    mocks.getActor.mockResolvedValue({ userId: staffBId, role: Role.ACCOUNTANT, roles: ["ACCOUNTANT"] });
    const pending = await getLeaveApprovalRequestsAction("PENDING");
    expect(pending.success && pending.data.requests.some((item) => item.id === request.id)).toBe(true);
    expect((await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" })).success).toBe(true);
    const approved = await getLeaveApprovalRequestsAction("APPROVED");
    expect(approved.success && approved.data.requests.some((item) => item.id === request.id)).toBe(true);
  });

  it("records a no-validation type without assigning a reviewer", async () => {
    await prisma.leaveTypeSetting.create({ data: {
      code: testLeaveTypeCode, label: "Nghỉ tự ghi nhận",
      approvalMode: "NO_VALIDATION", requiresApproval: true,
    } });
    mocks.getActor.mockResolvedValue({ userId: staffAId, role: Role.SALES, roles: ["SALES"] });
    expect((await createMyLeaveRequestAction({
      leaveType: testLeaveTypeCode, startDate: "2030-05-13", endDate: "2030-05-13", reason: "leave-test-no-validation",
    })).success).toBe(true);
    const request = await prisma.leaveRequest.findFirstOrThrow({ where: { reason: "leave-test-no-validation" } });
    expect(request.status).toBe("APPROVED");
    expect(request.assignedApproverId).toBeNull();
  });

  it("returns only the signed-in user's requests", async () => {
    await prisma.leaveRequest.createMany({
      data: [
        { userId: staffAId, leaveType: "SICK", startDate: new Date("2030-02-01"), endDate: new Date("2030-02-01"), reason: "leave-test-a" },
        { userId: staffBId, leaveType: "SICK", startDate: new Date("2030-02-02"), endDate: new Date("2030-02-02"), reason: "leave-test-b" },
      ],
    });
    mocks.getActor.mockResolvedValue({ userId: staffAId, role: Role.SALES, roles: ["SALES"] });

    const result = await getMyLeaveRequestsAction("ALL");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.requests.map((request) => request.userId)).toEqual([staffAId]);
  });

  it("limits a manager approval queue to subordinates", async () => {
    await prisma.leaveRequest.createMany({
      data: [
        { userId: staffAId, leaveType: "SICK", startDate: new Date("2030-03-01"), endDate: new Date("2030-03-01"), reason: "leave-test-a" },
        { userId: staffBId, leaveType: "SICK", startDate: new Date("2030-03-02"), endDate: new Date("2030-03-02"), reason: "leave-test-b" },
      ],
    });
    mocks.getActor.mockResolvedValue({ userId: managerId, role: Role.MANAGER, roles: ["MANAGER"] });
    mocks.hasEffectivePermission.mockResolvedValue(true);
    mocks.getSubordinateUserIds.mockResolvedValue([staffAId]);

    const result = await getLeaveApprovalRequestsAction("PENDING");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.requests.map((request) => request.userId)).toEqual([staffAId]);
  });

  it("rejects approval when the actor has no approval permission", async () => {
    mocks.getActor.mockResolvedValue({ userId: staffBId, role: Role.ACCOUNTANT, roles: ["ACCOUNTANT"] });
    mocks.hasEffectivePermission.mockResolvedValue(false);

    const result = await getLeaveApprovalRequestsAction("PENDING");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("Bạn không có quyền phê duyệt đơn nghỉ phép.");
  });

  it("approves a subordinate request, updates leave balance and notifies the owner", async () => {
    mocks.getActor.mockResolvedValue({ userId: staffAId, role: Role.SALES, roles: ["SALES"] });
    const submitted = await createMyLeaveRequestAction({
      leaveType: "ANNUAL", startDate: "2030-04-01", endDate: "2030-04-02", reason: "leave-test-approval",
    });
    expect(submitted.success).toBe(true);
    const request = await prisma.leaveRequest.findFirstOrThrow({ where: { userId: staffAId, reason: "leave-test-approval" } });
    mocks.getActor.mockResolvedValue({ userId: managerId, role: Role.MANAGER, roles: ["MANAGER"] });
    mocks.hasEffectivePermission.mockResolvedValue(true);
    mocks.getSubordinateUserIds.mockResolvedValue([staffAId]);

    const result = await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" });

    expect(result.success).toBe(true);
    const [updatedRequest, profile, notification] = await Promise.all([
      prisma.leaveRequest.findUnique({ where: { id: request.id } }),
      prisma.employeeProfile.findUnique({ where: { userId: staffAId } }),
      prisma.notification.findFirst({ where: { userId: staffAId, entityId: request.id } }),
    ]);
    expect(updatedRequest?.status).toBe("APPROVED");
    expect(updatedRequest?.approverId).toBe(managerId);
    expect(profile?.leaveUsed).toBe(0); // A future year must not consume the current year.
    expect((await getAnnualBalances(staffAId, 2030)).balance.leaveUsed).toBe(2);
    expect(notification?.link).toBe("/hr/nghi-phep");
  });
});
