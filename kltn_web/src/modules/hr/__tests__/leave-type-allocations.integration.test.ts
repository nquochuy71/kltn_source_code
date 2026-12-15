import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});
vi.mock("@/lib/actor", () => ({ requireActor: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { prisma } from "@/lib/db";
import { requireActor } from "@/lib/actor";
import { getLeaveTypeOfficerOptionsAction, getLeaveTypeSettingsAction, getLeaveTypeSettingDetailAction, saveLeaveTypeSettingAction, type SaveLeaveTypeInput } from "@/modules/timekeeping/configuration-actions";
import { createLeaveAllocations, decideLeaveAllocation, getAllocationContext, listLeaveAllocations, getLeaveAllocationDetail, updateLeaveAllocationDetails } from "../leave-allocation-service";
import { signMobileTokens } from "@/lib/mobile-auth";
import { GET as mobileAllocations } from "@/app/api/mobile/leave/allocations/route";
import { GET as mobileRequests } from "@/app/api/mobile/leave/requests/route";
import { readTypeBalances } from "../leave-balances";
import { changeLeaveRequest, createMyLeaveRequest, decideLeaveRequest } from "../leave-service";

const databaseUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const suffix = randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
const ids = Array.from({ length: 3 }, () => randomUUID());
const actors: Actor[] = ids.map((userId, index) => ({ userId, role: index ? "CEO" : "ACCOUNTANT", roles: [index ? "CEO" : "ACCOUNTANT"] }));
const annual = `TYPE_ANNUAL_${suffix}`, compensatory = `TYPE_COMP_${suffix}`, unlimited = `TYPE_FREE_${suffix}`;
const codes = [annual, compensatory, unlimited];
const dates = ["2031-05-13", "2031-05-14", "2031-05-15"];
const calendarName = `leave-type-${suffix}`;
let initialized = false;

async function configure(code: string, overrides = {}) {
  const result = await saveLeaveTypeSettingAction({
    code, label: code === annual ? "Synthetic annual leave" : code === compensatory ? "Synthetic compensatory leave" : "Synthetic unlimited leave",
    description: "Synthetic leave type regression", deductAnnualLeave: code !== unlimited,
    allocationApprovalRequired: true, employeeAllocationRequests: false, workCredit: 1,
    approvalMode: "EMPLOYEE_APPROVER", timeOffOfficerId: null, isActive: true, displayOrder: 900,
    ...overrides,
  });
  expect(result.success).toBe(true);
}

async function createGrant(code: string, days: number) {
  const result = await createLeaveAllocations(actors[2], {
    requestId: randomUUID(), userIds: [ids[0]], leaveTypeCode: code, name: "Synthetic per-type grant",
    type: "REGULAR", days, startDate: "2031-01-01", endDate: "2031-12-31", planId: null,
  });
  return result.ids[0];
}
async function grant(code: string, days: number) {
  const id = await createGrant(code, days);
  await decideLeaveAllocation(actors[2], { id, revision: 1, status: "APPROVED" });
  return id;
}
const balances = async () => Object.fromEntries((await prisma.$transaction(tx => readTypeBalances(tx, ids[0], dates[0])))
  .filter(row => codes.includes(row.code)).map(row => [row.code, row]));
const createRequest = async (leaveType = compensatory, endDate = dates[0]) => (await createMyLeaveRequest(actors[0], {
  leaveType, startDate: dates[0], endDate, reason: "Synthetic independent leave balances",
})).data.id;
const approvedInput = async (id: string) => {
  const row = await getLeaveAllocationDetail(actors[2], id);
  return { id, revision: row.revision, name: row.name, days: row.days, startDate: row.startDate, endDate: row.endDate };
};
const snapshot = async (id: string) => ({
  allocation: await prisma.leaveAllocation.findUniqueOrThrow({ where: { id }, include: { credits: { include: { debits: { orderBy: { id: "asc" } } } } } }),
  audit: await prisma.auditLog.count({ where: { entityId: id, action: "leave.allocation.details.update" } }),
});
const typeInput = (code: string, changes: Partial<SaveLeaveTypeInput> = {}): SaveLeaveTypeInput => ({ code, label: "Synthetic leave type",
  description: "Synthetic policy", deductAnnualLeave: true, allocationApprovalRequired: true, employeeAllocationRequests: false,
  workCredit: 1, approvalMode: "EMPLOYEE_APPROVER", escalationAfterHours: 2, isActive: true, displayOrder: 900, ...changes });
const typeDetail = async (code: string) => {
  const result = await getLeaveTypeSettingDetailAction(code);
  if (!result.success) throw new Error(result.error);
  return result.data;
};

describe.skipIf(!databaseUrl)("configured leave types keep grants, usage and refunds independent in PostgreSQL", () => {
  beforeAll(async () => {
    if (!databaseUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(databaseUrl).pathname)) throw new Error("Use an isolated kltn_mb_auth_* database");
    vi.stubEnv("MOBILE_PUSH_ENABLED", "false");
    vi.mocked(requireActor).mockResolvedValue(actors[2]);
    await prisma.user.createMany({ data: actors.map((actor, index) => ({ id: actor.userId,
      name: `Synthetic Leave Type ${index}`, email: `${actor.userId}@example.invalid`, passwordHash: "fixture-only", role: actor.role })) });
    initialized = true;
    await prisma.user.update({ where: { id: ids[0] }, data: { supervisorId: ids[1] } });
    await prisma.employeeProfile.createMany({ data: [0, 2].map(index => ({ userId: ids[index], code: `TYPE-${suffix}-${index}`, annualLeave: 0 })) });
    await prisma.workCalendarException.createMany({ data: dates.map(date => ({ date, name: calendarName, type: "WORKING_DAY" })) });
    for (const code of codes) await configure(code);
  });

  beforeEach(async () => {
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.leaveRequest.deleteMany({ where: { userId: ids[0] } });
    await prisma.leaveAllocation.deleteMany({ where: { userId: { in: ids } } });
    await prisma.leaveTypeSetting.updateMany({ where: { code: { in: [annual, compensatory] } }, data: { isActive: true, deductAnnualLeave: true,
      approvalMode: "EMPLOYEE_APPROVER", allocationApprovalRequired: true, timeOffOfficerId: null, workCredit: 1, escalationAfterHours: 2 } });
  });

  afterAll(async () => {
    try {
      if (initialized) {
        await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
        await prisma.leaveRequest.deleteMany({ where: { userId: ids[0] } });
        await prisma.leaveAllocation.deleteMany({ where: { userId: { in: ids } } });
        await prisma.leaveTypeSetting.deleteMany({ where: { code: { in: codes } } });
        await prisma.workCalendarException.deleteMany({ where: { name: calendarName } });
        await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
    } finally { await prisma.$disconnect(); vi.unstubAllEnvs(); }
  });

  it("uses the saved configuration for the request and allocation catalogs", async () => {
    const requestTypes = await getLeaveTypeSettingsAction(false);
    expect(requestTypes.success && requestTypes.data.map(row => row.code)).toEqual(expect.arrayContaining(codes));
    expect((await getAllocationContext(actors[2])).types.map(row => row.code)).toEqual(expect.arrayContaining([annual, compensatory]));
    expect((await getAllocationContext(actors[2])).types.some(row => row.code === unlimited)).toBe(false);
    await configure(compensatory, { deductAnnualLeave: false });
    expect((await getAllocationContext(actors[2])).types.some(row => row.code === compensatory)).toBe(false);
    await configure(compensatory, { isActive: false });
    const active = await getLeaveTypeSettingsAction(false);
    expect(active.success && active.data.some(row => row.code === compensatory)).toBe(false);
    expect((await getAllocationContext(actors[2])).types.some(row => row.code === compensatory)).toBe(false);
  });

  it("loads exact type details, including inactive types, without manufacturing a missing record", async () => {
    await prisma.leaveTypeSetting.update({ where: { code: annual }, data: { isActive: false } });
    const record = await typeDetail(annual);
    expect(record).toMatchObject({ code: annual, isActive: false, approvalMode: "EMPLOYEE_APPROVER" });
    expect(record.version).toMatch(/^\d{4}-/);
    expect(await getLeaveTypeSettingDetailAction(`MISSING_${suffix}`)).toMatchObject({ success: false, code: "NOT_FOUND" });
  });

  it("creates from the new page without overwriting an existing type", async () => {
    const code = `TYPE_CREATED_${suffix}`;
    try {
      expect((await saveLeaveTypeSettingAction(typeInput(code), { mode: "CREATE" })).success).toBe(true);
      const before = await typeDetail(code);
      expect(await saveLeaveTypeSettingAction(typeInput(code, { label: "Duplicate must not replace" }), { mode: "CREATE" })).toMatchObject({ success: false, code: "VALIDATION" });
      expect(await typeDetail(code)).toEqual(before);
    } finally { await prisma.leaveTypeSetting.deleteMany({ where: { code } }); }
  });

  it("rejects a forged code change without touching either existing type", async () => {
    const before = await typeDetail(annual), other = await typeDetail(compensatory);
    expect(await saveLeaveTypeSettingAction(typeInput(compensatory, { label: "Forged rename" }),
      { mode: "UPDATE", code: annual, version: before.version })).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await typeDetail(annual)).toEqual(before);
    expect(await typeDetail(compensatory)).toEqual(other);
  });

  it("edits policy fields directly and rejects stale submissions without overwriting them", async () => {
    const before = await typeDetail(annual);
    const input = typeInput(annual, { label: "Updated type label", description: "Updated policy description", displayOrder: 25,
      workCredit: 0.5, allocationApprovalRequired: false, employeeAllocationRequests: true, escalationAfterHours: 1.5, isActive: false });
    const mutation = { mode: "UPDATE" as const, code: annual, version: before.version };
    expect((await saveLeaveTypeSettingAction(input, mutation)).success).toBe(true);
    const after = await typeDetail(annual);
    expect(after).toMatchObject(input);
    expect(after.version).not.toBe(before.version);
    expect(await saveLeaveTypeSettingAction({ ...input, label: "Stale edit" }, mutation)).toMatchObject({ success: false, code: "CONFLICT" });
    expect(await typeDetail(annual)).toEqual(after);
  });

  it("serializes simultaneous edits from two open detail pages", async () => {
    const before = await typeDetail(annual), mutation = { mode: "UPDATE" as const, code: annual, version: before.version };
    const result = await Promise.all(["First detail", "Second detail"].map(label => saveLeaveTypeSettingAction(typeInput(annual, { label }), mutation)));
    expect(result.filter(row => row.success)).toHaveLength(1);
    expect(result.filter(row => !row.success && row.code === "CONFLICT")).toHaveLength(1);
    expect(["First detail", "Second detail"]).toContain((await typeDetail(annual)).label);
  });

  it("keeps existing request snapshots when the detail page changes the policy for new requests", async () => {
    await grant(annual, 2);
    const oldId = await createRequest(annual), before = await typeDetail(annual);
    expect((await saveLeaveTypeSettingAction(typeInput(annual, { label: "New type policy", workCredit: 0.5,
      deductAnnualLeave: false, approvalMode: "NO_VALIDATION", escalationAfterHours: 0.5 }),
    { mode: "UPDATE", code: annual, version: before.version })).success).toBe(true);
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: oldId } })).toMatchObject({ policyWorkCredit: 1,
      policyDeductAnnualLeave: true, approvalMode: "EMPLOYEE_APPROVER", escalationAfterHours: 2, status: "PENDING" });
    await decideLeaveRequest(actors[1], { requestId: oldId, status: "APPROVED" });
    const newer = (await createMyLeaveRequest(actors[0], { leaveType: annual, startDate: dates[1], endDate: dates[1], reason: "Synthetic new policy request" })).data.id;
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: newer } })).toMatchObject({ policyWorkCredit: 0.5,
      policyDeductAnnualLeave: false, approvalMode: "NO_VALIDATION", escalationAfterHours: 0.5, status: "APPROVED" });
    expect((await balances())[annual]).toMatchObject({ allocated: 2, used: 1, pending: 0, available: 1 });
  });

  it("enforces configuration permissions when reading or saving details", async () => {
    const before = await typeDetail(annual);
    vi.mocked(requireActor).mockResolvedValue(actors[0]);
    try {
      expect(await getLeaveTypeSettingDetailAction(annual)).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(await saveLeaveTypeSettingAction(typeInput(annual), { mode: "UPDATE", code: annual, version: before.version })).toMatchObject({ success: false, code: "FORBIDDEN" });
    } finally { vi.mocked(requireActor).mockResolvedValue(actors[2]); }
    expect(await typeDetail(annual)).toEqual(before);
  });

  it.each(["NO_VALIDATION", "EMPLOYEE_APPROVER"] as const)("saves %s without an officer even when allocations need approval", async approvalMode => {
    await configure(annual, { approvalMode, allocationApprovalRequired: true, timeOffOfficerId: null });
    const row = await prisma.leaveTypeSetting.findUniqueOrThrow({ where: { code: annual } });
    expect(row).toMatchObject({ approvalMode, timeOffOfficerId: null, requiresApproval: approvalMode !== "NO_VALIDATION" });
    await grant(annual, 12);
    const id = await createRequest(annual);
    const request = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
    expect(request).toMatchObject({ approvalMode, timeOffOfficerId: null,
      status: approvalMode === "NO_VALIDATION" ? "APPROVED" : "PENDING",
      assignedApproverId: approvalMode === "NO_VALIDATION" ? null : ids[1] });
    if (approvalMode === "EMPLOYEE_APPROVER") await decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED" });
    expect((await balances())[annual]).toMatchObject({ allocated: 12, used: 1, available: 11 });
  });

  it("rejects configuration of the historical two-step mode", async () => {
    const result = await saveLeaveTypeSettingAction({ code: annual, label: "Synthetic retired approval", deductAnnualLeave: true,
      workCredit: 1, approvalMode: "BOTH", timeOffOfficerId: null, isActive: true, displayOrder: 900 } as never);
    expect(result.success).toBe(false);
    expect((await prisma.leaveTypeSetting.findUniqueOrThrow({ where: { code: annual } })).approvalMode).toBe("EMPLOYEE_APPROVER");
  });

  it("validates the chosen officer and uses the configured name and reviewer for new requests", async () => {
    const input = typeInput(annual, { approvalMode: "TIME_OFF_OFFICER" });
    expect(await saveLeaveTypeSettingAction(input)).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await saveLeaveTypeSettingAction({ ...input, timeOffOfficerId: ids[0] })).toMatchObject({ success: false, code: "VALIDATION" });
    const options = await getLeaveTypeOfficerOptionsAction();
    expect(options.success && options.data.map(person => person.id)).toEqual(expect.arrayContaining([ids[1], ids[2]]));
    expect(options.success && options.data.map(person => person.id)).not.toContain(ids[0]);

    expect((await saveLeaveTypeSettingAction({ ...input, timeOffOfficerId: ids[2] })).success).toBe(true);
    expect(await typeDetail(annual)).toMatchObject({ approvalMode: "TIME_OFF_OFFICER", timeOffOfficerId: ids[2], timeOffOfficerName: "Synthetic Leave Type 2" });
    vi.stubEnv("MOBILE_JWT_SECRET", `leave-type-${randomUUID()}`);
    const { accessToken } = await signMobileTokens({ id: ids[0], email: `${ids[0]}@example.invalid`, role: actors[0].role });
    const response = await mobileRequests(new Request("http://localhost/api/mobile/leave/requests", { headers: { authorization: `Bearer ${accessToken}` } }));
    expect(response.status).toBe(200);
    expect((await response.json()).data.leaveTypes.find((type: { code: string }) => type.code === annual)).toMatchObject({
      approvalMode: "TIME_OFF_OFFICER", timeOffOfficerId: ids[2], timeOffOfficerName: "Synthetic Leave Type 2",
    });

    await grant(annual, 2);
    const firstId = await createRequest(annual);
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: firstId } })).toMatchObject({ approvalMode: "TIME_OFF_OFFICER", status: "PENDING", assignedApproverId: ids[2], timeOffOfficerId: ids[2] });
    await expect(decideLeaveRequest(actors[1], { requestId: firstId, status: "APPROVED" })).rejects.toThrow();
    expect((await saveLeaveTypeSettingAction({ ...input, timeOffOfficerId: ids[1] })).success).toBe(true);
    const secondId = (await createMyLeaveRequest(actors[0], { leaveType: annual, startDate: dates[1], endDate: dates[1], reason: "New fixed reviewer" })).data.id;
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: secondId } })).toMatchObject({ status: "PENDING", assignedApproverId: ids[1] });
    await decideLeaveRequest(actors[2], { requestId: firstId, status: "APPROVED" });
    await changeLeaveRequest(actors[0], { requestId: firstId, action: "REQUEST_CANCEL", reason: "Synthetic cancellation" });
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: firstId } })).toMatchObject({ status: "CANCEL_REQUESTED", assignedApproverId: ids[2] });
  });

  it("uses the employee's route for the officer's own leave and rejects a later inactive officer", async () => {
    await prisma.userPermissionOverride.create({ data: { userId: ids[0], permission: "hr.leave.approve", effect: "ALLOW" } });
    try {
      await configure(annual, { approvalMode: "TIME_OFF_OFFICER", timeOffOfficerId: ids[0] });
      await grant(annual, 1);
      const id = await createRequest(annual);
      expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).toMatchObject({ approvalMode: "EMPLOYEE_APPROVER", assignedApproverId: ids[1], timeOffOfficerId: null });
      await configure(annual, { approvalMode: "TIME_OFF_OFFICER", timeOffOfficerId: ids[2] });
      await prisma.user.update({ where: { id: ids[2] }, data: { active: false } });
      await expect(createMyLeaveRequest(actors[0], { leaveType: annual, startDate: dates[1], endDate: dates[1], reason: "Inactive fixed reviewer" }))
        .rejects.toThrow(/không còn hoạt động/);
    } finally {
      await prisma.user.update({ where: { id: ids[2] }, data: { active: true } });
      await prisma.userPermissionOverride.deleteMany({ where: { userId: ids[0], permission: "hr.leave.approve" } });
    }
  });

  it("does not grant allocation management through a former officer assignment", async () => {
    await prisma.leaveTypeSetting.update({ where: { code: annual }, data: { timeOffOfficerId: ids[0] } });
    await prisma.userPermissionOverride.create({ data: { userId: ids[0], permission: "hr.leave.approve", effect: "ALLOW" } });
    try {
      const { ids: allocations } = await createLeaveAllocations(actors[2], { requestId: randomUUID(), userIds: [ids[2]],
        leaveTypeCode: annual, name: "Synthetic managed allocation", days: 2, startDate: "2031-01-01", endDate: null });
      await expect(decideLeaveAllocation(actors[0], { id: allocations[0], revision: 1, status: "APPROVED" })).rejects.toThrow(/không có quyền quản lý cấp phép/);
      expect((await listLeaveAllocations(actors[0], {})).items).toHaveLength(0);
    } finally { await prisma.userPermissionOverride.deleteMany({ where: { userId: ids[0], permission: "hr.leave.approve" } }); }
  });

  it("rejects former accrual and plan payloads before creating an allocation", async () => {
    const input = { requestId: randomUUID(), userIds: [ids[0]], leaveTypeCode: annual, name: "Synthetic retired method",
      days: 1, startDate: "2031-01-01", endDate: null };
    await expect(createLeaveAllocations(actors[2], { ...input, type: "ACCRUAL", planId: "retired-plan" } as never)).rejects.toThrow();
    await expect(createLeaveAllocations(actors[2], { ...input, type: "REGULAR", planId: "retired-plan" } as never)).rejects.toThrow();
    expect(await prisma.leaveAllocation.count({ where: { userId: ids[0] } })).toBe(0);
    expect(await getAllocationContext(actors[2])).not.toHaveProperty("plans");
    const created = await createLeaveAllocations(actors[2], input);
    await decideLeaveAllocation(actors[2], { id: created.ids[0], revision: 1, status: "APPROVED" });
    const row = await prisma.leaveAllocation.findUniqueOrThrow({ where: { id: created.ids[0] }, include: { credits: true } });
    expect(row).toMatchObject({ type: "REGULAR", planId: null, days: 1 });
    expect(row.credits).toHaveLength(1);
    expect(row.credits[0].days).toBe(1);
  });

  it("keeps previously posted credits usable without approving or generating new accrual", async () => {
    const allocation = await prisma.leaveAllocation.create({ data: { userId: ids[0], createdById: ids[2], name: "Synthetic historical credit",
      type: "ACCRUAL", leaveTypeCode: compensatory, startDate: "2031-01-01", endDate: "2031-12-31" } });
    await expect(decideLeaveAllocation(actors[2], { id: allocation.id, revision: 1, status: "APPROVED" })).rejects.toThrow(/Chỉ hỗ trợ cấp phép cố định/);
    await prisma.leaveAllocation.update({ where: { id: allocation.id }, data: { status: "APPROVED", credits: { create: { key: "historical", days: 3, effectiveDate: "2031-01-01", expiresAt: "2031-12-31" } } } });
    const row = (await listLeaveAllocations(actors[2], {})).items.find(item => item.id === allocation.id);
    expect(row).toMatchObject({ canEdit: false, canReview: false, legacy: true });
    const requestId = await createRequest();
    await decideLeaveRequest(actors[1], { requestId, status: "APPROVED" });
    await changeLeaveRequest(actors[0], { requestId, action: "REQUEST_CANCEL", reason: "Synthetic refund of posted credit" });
    await changeLeaveRequest(actors[1], { requestId, action: "APPROVE_CANCEL" });
    expect((await balances())[compensatory]).toMatchObject({ allocated: 3, used: 0, pending: 0, available: 3 });
    expect(await prisma.leaveAllocationCredit.count({ where: { allocationId: allocation.id } })).toBe(1);
  });

  it("returns regular grants to mobile without plan fields or another employee's grants", async () => {
    const ownId = await grant(annual, 12);
    await createLeaveAllocations(actors[2], { requestId: randomUUID(), userIds: [ids[2]], leaveTypeCode: annual,
      name: "Synthetic other employee grant", days: 2, startDate: "2031-01-01", endDate: null });
    vi.stubEnv("MOBILE_JWT_SECRET", `synthetic-regular-grants-${randomUUID()}`);
    const token = (await signMobileTokens({ id: ids[0], email: `${ids[0]}@example.invalid`, role: "ACCOUNTANT" })).accessToken;
    const response = await mobileAllocations(new Request("http://localhost/api/mobile/leave/allocations", { headers: { authorization: `Bearer ${token}` } }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.items.map((item: { id: string }) => item.id)).toEqual([ownId]);
    expect(body.data.items[0]).toMatchObject({ type: "REGULAR", days: 12, leaveTypeCode: annual });
    expect(body.data.items[0]).not.toHaveProperty("planName");
    expect(body.data.items[0]).not.toHaveProperty("planId");
  });

  it("credits 12 annual days and 2 compensatory days only after their separate grants are approved", async () => {
    const first = await createGrant(annual, 12);
    expect((await balances())[annual]).toBeUndefined();
    await decideLeaveAllocation(actors[2], { id: first, revision: 1, status: "APPROVED" });
    const second = await createGrant(compensatory, 2);
    expect((await balances())[compensatory]).toBeUndefined();
    await decideLeaveAllocation(actors[2], { id: second, revision: 1, status: "APPROVED" });
    expect(await balances()).toMatchObject({
      [annual]: { allocated: 12, used: 0, pending: 0, available: 12 },
      [compensatory]: { allocated: 2, used: 0, pending: 0, available: 2 },
    });
  });

  it("filters departments before pagination and combines filters without widening employee access", async () => {
    const departmentIds = [randomUUID(), randomUUID()];
    const query = `Department filter ${suffix}`;
    await prisma.department.createMany({ data: departmentIds.map((id, index) => ({ id, name: `${query} ${index}`, code: `FILTER-${suffix}-${index}` })) });
    try {
      await prisma.user.update({ where: { id: ids[0] }, data: { departmentId: departmentIds[0] } });
      await prisma.user.update({ where: { id: ids[2] }, data: { departmentId: departmentIds[1] } });
      await prisma.leaveAllocation.createMany({ data: Array.from({ length: 33 }, (_, index) => ({
        userId: ids[index < 31 ? 0 : 2], createdById: ids[2], name: `${query} ${index}`, leaveTypeCode: annual,
        days: 1, startDate: "2031-01-01", status: index === 0 || index === 31 ? "PENDING" as const : "APPROVED" as const,
      })) });
      expect((await getAllocationContext(actors[2])).departments.map(row => row.id)).toEqual(expect.arrayContaining(departmentIds));
      expect((await getAllocationContext(actors[0])).departments).toEqual([]);

      const first = await listLeaveAllocations(actors[2], { departmentId: departmentIds[0], q: query });
      expect(first.pagination).toMatchObject({ totalItems: 31, totalPages: 2 });
      expect(first.items).toHaveLength(30);
      expect(first.items.every(row => row.userId === ids[0])).toBe(true);
      const second = await listLeaveAllocations(actors[2], { departmentId: departmentIds[0], q: query, page: 2 });
      expect(second.items).toHaveLength(1);
      expect(second.items[0].userId).toBe(ids[0]);
      const pending = await listLeaveAllocations(actors[2], { departmentId: departmentIds[0], status: "PENDING", q: query });
      expect(pending.pagination.totalItems).toBe(1);
      expect(pending.items[0]).toMatchObject({ userId: ids[0], status: "PENDING" });
      expect((await listLeaveAllocations(actors[2], { departmentId: departmentIds[0], mine: true })).pagination.totalItems).toBe(0);
      expect((await listLeaveAllocations(actors[2], { departmentId: departmentIds[1], mine: true })).pagination.totalItems).toBe(2);
      expect((await listLeaveAllocations(actors[2], { departmentId: departmentIds[0], q: "No matching allocation" })).items).toHaveLength(0);
      expect((await listLeaveAllocations(actors[0], { departmentId: departmentIds[1] })).pagination.totalItems).toBe(0);
      expect((await listLeaveAllocations(actors[0], { departmentId: departmentIds[0] })).pagination.totalItems).toBe(31);
      expect((await listLeaveAllocations(actors[2], { departmentId: "missing-department" })).items).toHaveLength(0);
      await expect(listLeaveAllocations(actors[2], { departmentId: "x".repeat(192) })).rejects.toThrow();
    } finally {
      await prisma.user.updateMany({ where: { id: { in: ids } }, data: { departmentId: null } });
      await prisma.department.deleteMany({ where: { id: { in: departmentIds } } });
    }
  });

  it("opens exact allocation details only for its owner or an allocation manager", async () => {
    const id = await createGrant(annual, 12);
    expect(await getLeaveAllocationDetail(actors[0], id)).toMatchObject({ id, userId: ids[0], name: "Synthetic per-type grant", canEdit: false, canReview: false });
    expect(await getLeaveAllocationDetail(actors[2], id)).toMatchObject({ canEdit: true, canReview: true, createdByName: "Synthetic Leave Type 2" });
    const other = (await createLeaveAllocations(actors[2], { requestId: randomUUID(), userIds: [ids[2]], leaveTypeCode: annual,
      name: "Synthetic private allocation", days: 2, startDate: "2031-01-01", endDate: null })).ids[0];
    await expect(getLeaveAllocationDetail(actors[0], other)).rejects.toThrow(/Không tìm thấy/);
    await expect(getLeaveAllocationDetail(actors[0], "missing-allocation")).rejects.toThrow(/Không tìm thấy/);
  });

  it("edits a pending allocation through its revision while rejecting stale edits", async () => {
    const id = await createGrant(annual, 12), before = await getLeaveAllocationDetail(actors[2], id);
    const input = { allocationId: id, revision: before.revision, requestId: randomUUID(), userIds: [ids[0]], leaveTypeCode: compensatory,
      name: "Synthetic changed pending grant", days: 2, startDate: "2031-01-01", endDate: "2031-12-31" };
    await createLeaveAllocations(actors[2], input);
    await expect(createLeaveAllocations(actors[2], input)).rejects.toThrow(/đã thay đổi/);
    const detail = await getLeaveAllocationDetail(actors[2], id);
    expect(detail).toMatchObject({ name: input.name, leaveTypeCode: compensatory, days: 2, revision: before.revision + 1 });
    expect(await prisma.leaveAllocationCredit.count({ where: { allocationId: id } })).toBe(0);
  });

  it("edits an approved description without changing entitlement or existing leave usage", async () => {
    const id = await grant(annual, 12), requestId = await createRequest(annual);
    await decideLeaveRequest(actors[1], { requestId, status: "APPROVED" });
    const before = await getLeaveAllocationDetail(actors[2], id);
    expect(before).toMatchObject({ canEdit: false, canEditDetails: true });
    const credits = await prisma.leaveAllocationCredit.findMany({ where: { allocationId: id }, include: { debits: true } });
    const input = await approvedInput(id);
    await updateLeaveAllocationDetails(actors[2], { ...input, name: "Updated grant description" });
    const after = await getLeaveAllocationDetail(actors[2], id);
    expect(after).toMatchObject({ name: "Updated grant description", note: before.note, days: 12, leaveTypeCode: annual,
      startDate: before.startDate, endDate: before.endDate, revision: before.revision + 1, reviewedByName: before.reviewedByName, reviewedAt: before.reviewedAt });
    expect(await prisma.leaveAllocationCredit.findMany({ where: { allocationId: id }, include: { debits: true } })).toEqual(credits);
    expect((await balances())[annual]).toMatchObject({ used: 1, available: 11 });
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "leave.allocation.details.update" } })).toBe(1);
    await expect(updateLeaveAllocationDetails(actors[2], { ...input, name: "Stale edit" })).rejects.toThrow(/đã thay đổi/);
  });

  it("blocks immutable fields and unauthorized edits to an approved allocation", async () => {
    const id = await grant(annual, 12), detail = await getLeaveAllocationDetail(actors[2], id);
    const input = await approvedInput(id);
    for (const forbidden of [{ note: "Changed note" }, { leaveTypeCode: compensatory }, { userId: ids[2] }, { status: "PENDING" }, { reviewedById: ids[0] }]) {
      await expect(updateLeaveAllocationDetails(actors[2], { ...input, ...forbidden })).rejects.toThrow();
    }
    await expect(updateLeaveAllocationDetails(actors[0], input)).rejects.toThrow(/không có quyền/);
    await expect(createLeaveAllocations(actors[2], { allocationId: id, revision: detail.revision, requestId: randomUUID(), userIds: [ids[0]],
      leaveTypeCode: annual, name: detail.name, days: 99, startDate: detail.startDate, endDate: detail.endDate })).rejects.toThrow(/đã thay đổi/);
    expect((await getLeaveAllocationDetail(actors[2], id)).days).toBe(12);
  });

  it("keeps refused allocations read-only and rejects deactivated readers", async () => {
    const id = await createGrant(annual, 12);
    await decideLeaveAllocation(actors[2], { id, revision: 1, status: "REFUSED", reason: "Synthetic refusal detail" });
    const row = await getLeaveAllocationDetail(actors[2], id);
    expect(row).toMatchObject({ canEdit: false, canEditDetails: false, canReview: false, refusalReason: "Synthetic refusal detail" });
    await expect(updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), name: "Refused edit" })).rejects.toThrow(/đã thay đổi/);
    await prisma.user.update({ where: { id: ids[0] }, data: { active: false } });
    try { await expect(getLeaveAllocationDetail(actors[0], id)).rejects.toThrow(/không còn hoạt động/); }
    finally { await prisma.user.update({ where: { id: ids[0] }, data: { active: true } }); }
  });

  it("updates an approved grant and its existing credit while preserving approval and mobile visibility", async () => {
    const id = await grant(annual, 12), before = (await snapshot(id)).allocation;
    await updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), name: "Revised approved grant", days: 15,
      startDate: "2031-02-01", endDate: "2031-11-30" });
    const after = (await snapshot(id)).allocation;
    expect(after).toMatchObject({ name: "Revised approved grant", days: 15, startDate: "2031-02-01", endDate: "2031-11-30",
      status: "APPROVED", reviewedById: before.reviewedById, reviewedAt: before.reviewedAt, note: before.note, revision: before.revision + 1 });
    expect(after.credits).toHaveLength(1);
    expect(after.credits[0]).toMatchObject({ id: before.credits[0].id, days: 15, effectiveDate: after.startDate, expiresAt: after.endDate });
    expect((await balances())[annual]).toMatchObject({ allocated: 15, available: 15 });
    await updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), endDate: null });
    expect((await snapshot(id)).allocation.credits[0].expiresAt).toBeNull();
    vi.stubEnv("MOBILE_JWT_SECRET", `synthetic-approved-edit-${randomUUID()}`);
    const token = (await signMobileTokens({ id: ids[0], email: `${ids[0]}@example.invalid`, role: "ACCOUNTANT" })).accessToken;
    const response = await mobileAllocations(new Request("http://localhost/api/mobile/leave/allocations", { headers: { authorization: `Bearer ${token}` } }));
    expect(response.status).toBe(200);
    expect((await response.json()).data.items).toEqual(expect.arrayContaining([expect.objectContaining({ id, days: 15, startDate: "2031-02-01", endDate: null })]));
  });

  it.each(["PENDING", "APPROVED", "CANCEL_REQUESTED"] as const)("rolls back a reduction that would underfund %s leave", async status => {
    const id = await grant(compensatory, 3), requestId = await createRequest(compensatory, dates[2]);
    if (status !== "PENDING") await decideLeaveRequest(actors[1], { requestId, status: "APPROVED" });
    if (status === "CANCEL_REQUESTED") await changeLeaveRequest(actors[0], { requestId, action: "REQUEST_CANCEL", reason: "Synthetic cancellation awaiting approval" });
    const before = await snapshot(id);
    await expect(updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), name: "Must roll back too", days: 2 })).rejects.toThrow(/thiếu phép/);
    expect(await snapshot(id)).toEqual(before);
    expect((await balances())[compensatory].available).toBe(0);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id: requestId } })).status).toBe(status);
  });

  it("reduces to exactly approved plus pending usage without losing fractional precision", async () => {
    const id = await grant(compensatory, 3), approved = await createRequest();
    await decideLeaveRequest(actors[1], { requestId: approved, status: "APPROVED" });
    const pending = (await createMyLeaveRequest(actors[0], { leaveType: compensatory, startDate: dates[1], endDate: dates[1], reason: "Synthetic second leave" })).data.id;
    await updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), days: 2 });
    expect((await balances())[compensatory]).toMatchObject({ allocated: 2, used: 1, pending: 1, available: 0 });
    const before = await snapshot(id);
    await expect(updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), days: 1.99999 })).rejects.toThrow(/thiếu phép/);
    expect(await snapshot(id)).toEqual(before);
    await decideLeaveRequest(actors[1], { requestId: pending, status: "APPROVED" });
    expect((await balances())[compensatory]).toMatchObject({ used: 2, pending: 0, available: 0 });
  });

  it.each([{ startDate: "2031-05-14" }, { endDate: "2031-05-14" }])("rejects validity changes leaving a reserved date uncovered: %j", async change => {
    const id = await grant(compensatory, 3);
    await createRequest(compensatory, dates[2]);
    const before = await snapshot(id);
    await expect(updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), ...change })).rejects.toThrow(/thiếu phép/);
    expect(await snapshot(id)).toEqual(before);
  });

  it("reassigns usage to another valid grant of the same type and supports approval and refund afterwards", async () => {
    await grant(annual, 12);
    const id = await grant(compensatory, 2), requestId = await createRequest();
    const alternative = await grant(compensatory, 1);
    await updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), days: 1, startDate: dates[1] });
    const debits = await prisma.leaveAllocationDebit.findMany({ where: { requestId }, include: { credit: true } });
    expect(debits).toHaveLength(1);
    expect(debits[0]).toMatchObject({ days: 1, date: dates[0], credit: { allocationId: alternative } });
    expect((await balances())[compensatory]).toMatchObject({ allocated: 1, pending: 1, available: 0 });
    expect((await balances())[annual]).toMatchObject({ allocated: 12, available: 12 });
    await decideLeaveRequest(actors[1], { requestId, status: "APPROVED" });
    await changeLeaveRequest(actors[0], { requestId, action: "REQUEST_CANCEL", reason: "Synthetic refund after reassignment" });
    await changeLeaveRequest(actors[1], { requestId, action: "APPROVE_CANCEL" });
    expect((await balances())[compensatory]).toMatchObject({ used: 0, pending: 0, available: 1 });
  });

  it("cannot fund a revised grant's outstanding leave from another type", async () => {
    const id = await grant(compensatory, 2);
    await createRequest();
    await grant(annual, 12);
    const before = await snapshot(id);
    await expect(updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), days: 0.5 })).rejects.toThrow(/thiếu phép/);
    expect(await snapshot(id)).toEqual(before);
  });

  it("splits an existing reservation while retaining its original debit identity and exact amount", async () => {
    const id = await grant(compensatory, 1), requestId = await createRequest();
    const original = await prisma.leaveAllocationDebit.findFirstOrThrow({ where: { requestId } });
    const alternative = await grant(compensatory, 1);
    await updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), days: 0.5 });
    const debits = await prisma.leaveAllocationDebit.findMany({ where: { requestId }, include: { credit: true } });
    expect(debits).toHaveLength(2);
    expect(debits.find(debit => debit.id === original.id)).toMatchObject({ days: 0.5, creditId: original.creditId });
    expect(debits.find(debit => debit.credit.allocationId === alternative)).toMatchObject({ days: 0.5 });
    expect((await balances())[compensatory]).toMatchObject({ allocated: 1.5, pending: 1, available: 0.5 });
    await decideLeaveRequest(actors[1], { requestId, status: "APPROVED" });
    expect((await balances())[compensatory]).toMatchObject({ used: 1, pending: 0, available: 0.5 });
  });

  it("shares the employee lock with concurrent leave submission so a reduction cannot overbook the grant", async () => {
    const id = await grant(compensatory, 1), input = await approvedInput(id);
    const results = await Promise.allSettled([updateLeaveAllocationDetails(actors[2], { ...input, days: 0.5 }), createRequest()]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    const balance = (await balances())[compensatory];
    const submitted = results[1].status === "fulfilled";
    expect(balance).toMatchObject({ allocated: submitted ? 1 : 0.5, pending: submitted ? 1 : 0, available: submitted ? 0 : 0.5 });
    expect(await prisma.leaveRequest.count({ where: { userId: ids[0] } })).toBe(submitted ? 1 : 0);
  });

  it.each(["WITHDRAW", "REJECTED", "CANCELLED"] as const)("preserves %s debit history without consuming the reduced grant", async status => {
    const id = await grant(compensatory, 2), requestId = await createRequest();
    if (status === "WITHDRAW") await changeLeaveRequest(actors[0], { requestId, action: "WITHDRAW", reason: "Synthetic withdrawal" });
    else if (status === "REJECTED") await decideLeaveRequest(actors[1], { requestId, status, rejectReason: "Synthetic rejection" });
    else {
      await decideLeaveRequest(actors[1], { requestId, status: "APPROVED" });
      await changeLeaveRequest(actors[0], { requestId, action: "REQUEST_CANCEL", reason: "Synthetic cancellation" });
      await changeLeaveRequest(actors[1], { requestId, action: "APPROVE_CANCEL" });
    }
    const debits = await prisma.leaveAllocationDebit.findMany({ where: { requestId } });
    await updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), days: 0.5, startDate: dates[1] });
    expect(await prisma.leaveAllocationDebit.findMany({ where: { requestId } })).toEqual(debits);
    const later = await prisma.$transaction(tx => readTypeBalances(tx, ids[0], dates[1]));
    expect(later.find(row => row.code === compensatory)).toMatchObject({ allocated: 0.5, used: 0, pending: 0, available: 0.5 });
  });

  it("serializes concurrent changes and rejects the stale revision", async () => {
    const id = await grant(annual, 12), input = await approvedInput(id);
    const results = await Promise.allSettled([8, 9].map(days => updateLeaveAllocationDetails(actors[2], { ...input, days })));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(result => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason.message).toMatch(/đã thay đổi/);
    const row = (await snapshot(id)).allocation;
    expect([8, 9]).toContain(row.days);
    expect(row.revision).toBe(input.revision + 1);
    expect(row.credits[0].days).toBe(row.days);
    expect((await balances())[annual].available).toBe(row.days);
  });

  it("protects historical opening usage and rejects inconsistent regular credits", async () => {
    const id = await grant(annual, 12);
    await prisma.leaveAllocation.update({ where: { id }, data: { legacyOpeningUsed: 3 } });
    const input = await approvedInput(id), before = await snapshot(id);
    await expect(updateLeaveAllocationDetails(actors[2], { ...input, days: 2 })).rejects.toThrow(/dữ liệu cũ/);
    await expect(updateLeaveAllocationDetails(actors[2], { ...input, startDate: "2032-01-01", endDate: null })).rejects.toThrow(/năm khác/);
    expect(await snapshot(id)).toEqual(before);
    await updateLeaveAllocationDetails(actors[2], { ...input, days: 3 });
    expect((await balances())[annual]).toMatchObject({ allocated: 3, used: 3, available: 0 });
    await prisma.leaveAllocationCredit.deleteMany({ where: { allocationId: id } });
    const missingCredit = await snapshot(id);
    await expect(updateLeaveAllocationDetails(actors[2], { ...await approvedInput(id), days: 4 })).rejects.toThrow(/bút toán cấp hợp lệ/);
    expect(await snapshot(id)).toEqual(missingCredit);
  });

  it("rejects invalid approved amounts and date ranges without changing persisted entitlement", async () => {
    const id = await grant(annual, 12), input = await approvedInput(id), before = await snapshot(id);
    for (const invalid of [{ days: 0 }, { days: -1 }, { days: Number.NaN }, { days: Number.POSITIVE_INFINITY }, { days: 10001 },
      { startDate: "2031-02-30" }, { endDate: "2030-12-31" }, { startDate: "1999-01-01" }]) {
      await expect(updateLeaveAllocationDetails(actors[2], { ...input, ...invalid })).rejects.toThrow();
    }
    expect(await snapshot(id)).toEqual(before);
  });

  it("reserves, approves and refunds compensatory leave without changing the annual grant", async () => {
    await grant(annual, 12); await grant(compensatory, 2);
    const id = await createRequest();
    expect(await balances()).toMatchObject({ [annual]: { available: 12 }, [compensatory]: { used: 0, pending: 1, available: 1 } });
    const debits = await prisma.leaveAllocationDebit.findMany({ where: { requestId: id }, include: { credit: { include: { allocation: true } } } });
    expect(debits).toHaveLength(1);
    expect(debits[0].credit.allocation.leaveTypeCode).toBe(compensatory);
    await decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED" });
    expect(await balances()).toMatchObject({
      [annual]: { allocated: 12, used: 0, pending: 0, available: 12 },
      [compensatory]: { allocated: 2, used: 1, pending: 0, remaining: 1, available: 1 },
    });
    await changeLeaveRequest(actors[0], { requestId: id, action: "REQUEST_CANCEL", reason: "Synthetic cancellation" });
    expect((await balances())[compensatory].used).toBe(1);
    await changeLeaveRequest(actors[1], { requestId: id, action: "APPROVE_CANCEL" });
    expect(await balances()).toMatchObject({ [annual]: { used: 0, available: 12 }, [compensatory]: { used: 0, pending: 0, available: 2 } });
  });

  it.each(["WITHDRAW", "REJECTED"] as const)("releases a pending compensatory reservation on %s into the same type", async action => {
    await grant(annual, 12); await grant(compensatory, 2);
    const id = await createRequest();
    if (action === "WITHDRAW") await changeLeaveRequest(actors[0], { requestId: id, action, reason: "Synthetic withdrawal" });
    else await decideLeaveRequest(actors[1], { requestId: id, status: action, rejectReason: "Synthetic rejection" });
    expect(await balances()).toMatchObject({ [annual]: { used: 0, available: 12 }, [compensatory]: { used: 0, pending: 0, available: 2 } });
  });

  it("never borrows annual days when the compensatory grant is absent or insufficient", async () => {
    await grant(annual, 12);
    await expect(createRequest()).rejects.toThrow(/chưa có đủ/);
    await grant(compensatory, 2);
    await expect(createRequest(compensatory, dates[2])).rejects.toThrow(/chưa có đủ/);
    expect(await prisma.leaveRequest.count({ where: { userId: ids[0] } })).toBe(0);
    expect(await balances()).toMatchObject({ [annual]: { available: 12, pending: 0 }, [compensatory]: { available: 2, pending: 0 } });
  });

  it("allows requesting a type without allocation while leaving both grant balances untouched", async () => {
    await grant(annual, 12); await grant(compensatory, 2);
    await expect(createGrant(unlimited, 1)).rejects.toThrow(/không yêu cầu cấp phép/);
    const id = await createRequest(unlimited);
    await decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED" });
    expect(await prisma.leaveAllocationDebit.count({ where: { requestId: id } })).toBe(0);
    expect(await balances()).toMatchObject({ [annual]: { used: 0, available: 12 }, [compensatory]: { used: 0, available: 2 } });
  });
});
