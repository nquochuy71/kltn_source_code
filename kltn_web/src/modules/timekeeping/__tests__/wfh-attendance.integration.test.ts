import { randomUUID } from "node:crypto";
import type { LeaveStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});

import { prisma } from "@/lib/db";
import { getActor } from "@/lib/actor";
import { signMobileTokens } from "@/lib/mobile-auth";
import { changeLeaveRequest, decideLeaveRequest } from "@/modules/hr/leave-service";
import { buildMonthlyTimesheet } from "../monthly-timesheet-service";
import { decideAttendanceAdjustmentAction, getDailyAttendanceAction, getMonthlyTimesheetAction } from "../timesheet-actions";
import { GET as todayRoute } from "@/app/api/mobile/attendance/today/route";
import { GET as historyRoute } from "@/app/api/mobile/attendance/history/route";
import { POST as checkInRoute } from "@/app/api/mobile/attendance/checkin/route";
import { POST as checkOutRoute } from "@/app/api/mobile/attendance/checkout/route";

const databaseUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const prefix = `wfh-attendance-${randomUUID()}`;
const ownerId = `${prefix}-employee`, managerId = `${prefix}-manager`, otherId = `${prefix}-other`;
const ids = [ownerId, managerId, otherId];
const owner: Actor = { userId: ownerId, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
const manager: Actor = { userId: managerId, role: "CEO", roles: ["CEO"] };
const date = "2098-05-06", month = "2098-05";
const time = (value: string) => new Date(`${date}T${value}:00+07:00`);
const selfie = "data:image/jpeg;base64,/9j/2Q==";
let initialized = false;

async function clear() {
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
  await prisma.timekeepingAdjustment.deleteMany({ where: { userId: { in: ids } } });
  await prisma.timekeepingLog.deleteMany({ where: { userId: { in: ids } } });
  await prisma.leaveRequest.deleteMany({ where: { userId: { in: ids } } });
}

function createWfh(status: LeaveStatus = "PENDING", userId = ownerId, requestDate = date, workingDates = [requestDate]) {
  return prisma.leaveRequest.create({ data: {
    userId, leaveType: "WFH", leaveTypeCode: "WFH", status,
    startDate: new Date(`${requestDate}T00:00:00Z`), endDate: new Date(`${requestDate}T00:00:00Z`),
    daysCount: 1, period: "FULL_DAY", workingDates, reason: "Synthetic remote work request",
    policyLabel: "Synthetic WFH", policyWorkCredit: 1, policyDeductAnnualLeave: false,
    approvalMode: "EMPLOYEE_APPROVER", assignedApproverId: managerId,
  } });
}

function createLog(outside = true, checkout = true) {
  return prisma.timekeepingLog.create({ data: {
    userId: ownerId, date, checkInTime: time("08:00"), checkOutTime: checkout ? time("17:00") : null,
    checkInLat: 11, checkInLng: 107, checkOutLat: checkout ? 11 : null, checkOutLng: checkout ? 107 : null,
    checkInPhoto: selfie, checkOutPhoto: checkout ? selfie : null,
    isFlaggedLocation: outside, status: outside ? "FLAGGED" : "NORMAL", workHours: checkout ? 8 : 0,
  } });
}

async function mobile(path = "today", body?: unknown) {
  const token = (await signMobileTokens({ id: ownerId, email: `${ownerId}@example.invalid`, role: "ACCOUNTANT" })).accessToken;
  const request = new Request(`http://localhost/api/mobile/attendance/${path}`, {
    method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const handler = path === "checkin" ? checkInRoute : path === "checkout" ? checkOutRoute : path.startsWith("history") ? historyRoute : todayRoute;
  const response = await handler(request);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  const result = await response.json();
  expect(result.success).toBe(true);
  return result.data;
}

async function sheet() {
  const result = await buildMonthlyTimesheet(month, ownerId);
  return result.data.rows[0];
}

describe.skipIf(!databaseUrl)("WFH approval and recognized attendance in PostgreSQL", () => {
  beforeAll(async () => {
    if (!databaseUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(databaseUrl).pathname)) throw new Error("Use an isolated kltn_mb_auth_* database");
    vi.stubEnv("MOBILE_PUSH_ENABLED", "false");
    vi.stubEnv("MOBILE_JWT_SECRET", `synthetic-wfh-${randomUUID()}`);
    await prisma.user.createMany({ data: ids.map(id => ({
      id, email: `${id}@example.invalid`, name: id, passwordHash: "synthetic-fixture", role: id === managerId ? "CEO" : "ACCOUNTANT",
    })) });
    initialized = true;
    await prisma.employeeProfile.createMany({ data: [ownerId, otherId].map(userId => ({ userId, code: userId, annualLeave: 0 })) });
    await prisma.user.updateMany({ where: { id: { in: [ownerId, otherId] } }, data: { supervisorId: managerId, leaveApproverId: managerId } });
    await prisma.timekeepingSetting.create({ data: {
      id: prefix, effectiveDate: new Date(`${month}-01T00:00:00Z`), isActive: true,
      workingDays: ["T2", "T3", "T4", "T5", "T6", "T7", "CN"], rolesRequireSelfie: [],
      standardCheckIn: "08:00", standardCheckOut: "17:00", lateThreshold: "08:15",
      lunchBreakStart: "12:00", lunchBreakEnd: "13:00", lunchBreakDuration: 1, maxWorkHoursPerDay: 8,
      officeLatitude: 10, officeLongitude: 106, officeRadiusMeters: 200,
    } });
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  beforeEach(async () => {
    vi.setSystemTime(time("17:00"));
    await clear();
    vi.mocked(getActor).mockResolvedValue(manager);
  });

  afterAll(async () => {
    vi.useRealTimers();
    try {
      if (initialized) {
        await clear();
        await prisma.timekeepingSetting.deleteMany({ where: { id: prefix } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
    } finally { await prisma.$disconnect(); vi.unstubAllEnvs(); }
  });

  it("records outside check-in/out but recognizes no work until the actual WFH approval", async () => {
    const request = await createWfh();
    vi.setSystemTime(time("08:00"));
    expect(await mobile("checkin", { date, lat: 11, lng: 107, photoUrl: selfie }))
      .toMatchObject({ isFlaggedLocation: true, requiresLocationReview: true, approvedWfhPeriods: [] });
    vi.setSystemTime(time("17:00"));
    await mobile("checkout", { date, lat: 11, lng: 107, photoUrl: selfie });

    const history = await mobile(`history?month=${month}`);
    expect(history.summary).toMatchObject({ creditedDays: 0, remoteDays: 0, presentDays: 0, totalHours: 8 });
    expect(history.days.find((day: { date: string }) => day.date === date)).toMatchObject({ creditedDays: 0, status: "NEEDS_REVIEW" });
    vi.mocked(getActor).mockResolvedValue(owner);
    const web = await getMonthlyTimesheetAction(month, "self");
    expect(web.success && web.data.rows[0].creditedDays).toBe(0);

    const evidence = await prisma.timekeepingLog.findUniqueOrThrow({ where: { userId_date: { userId: ownerId, date } } });
    await decideLeaveRequest(manager, { requestId: request.id, status: "APPROVED" });
    expect(await sheet()).toMatchObject({ creditedDays: 1, remoteDays: 1, totalHours: 8 });
    expect(await mobile()).toMatchObject({ isFlaggedLocation: true, requiresLocationReview: false, approvedWfhPeriods: ["FULL_DAY"] });
    const after = await prisma.timekeepingLog.findUniqueOrThrow({ where: { id: evidence.id } });
    for (const key of ["checkInTime", "checkOutTime", "checkInLat", "checkOutLat", "checkInPhoto", "checkOutPhoto", "workHours", "isFlaggedLocation"] as const) {
      expect(after[key]).toEqual(evidence[key]);
    }
  });

  it("excludes days before hire from missing attendance and still shows existing evidence", async () => {
    await prisma.employeeProfile.update({ where: { userId: ownerId }, data: { hireDate: new Date(`${month}-07T00:00:00Z`) } });
    try {
      const before = await getDailyAttendanceAction(date);
      expect(before.success && before.data.rows.some(row => row.userId === ownerId)).toBe(false);
      const row = await sheet();
      expect(row).toMatchObject({ elapsedScheduledDays: 0, absentDays: 0, missingDays: 0 });
      expect(row.days.find(day => day.date === date)).toMatchObject({ status: "DAY_OFF", statusDetail: "Chưa vào làm", creditedDays: 0 });
      await createLog(false);
      const withEvidence = await getDailyAttendanceAction(date);
      expect(withEvidence.success && withEvidence.data.rows.find(day => day.userId === ownerId)).toMatchObject({ status: "ON_TIME" });
      expect(await sheet()).toMatchObject({ creditedDays: 1, absentDays: 0, missingDays: 0 });
    } finally {
      await prisma.employeeProfile.update({ where: { userId: ownerId }, data: { hireDate: null } });
    }
  });

  it.each(["PENDING", "REJECTED", "WITHDRAWN", "CANCELLED"] as const)("does not authorize location or work from a %s WFH request", async status => {
    await createWfh(status); await createLog();
    expect(await sheet()).toMatchObject({ creditedDays: 0, remoteDays: 0, totalHours: 8 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: true, approvedWfhPeriods: [] });
  });

  it("exposes approved WFH before the first check-in without creating attendance or work credit", async () => {
    await createWfh("APPROVED");
    expect(await mobile()).toMatchObject({
      nextAction: "checkin", checkInTime: null, checkOutTime: null,
      approvedWfhPeriods: ["FULL_DAY"], requiresLocationReview: false,
    });
    expect(await sheet()).toMatchObject({ creditedDays: 0, remoteDays: 0, totalHours: 0 });
    expect(await prisma.timekeepingLog.count({ where: { userId: ownerId } })).toBe(0);
  });

  it("retains WFH while cancellation awaits approval, then recalculates work when cancellation is accepted", async () => {
    const request = await createWfh("APPROVED"); await createLog();
    await changeLeaveRequest(owner, { requestId: request.id, action: "REQUEST_CANCEL", reason: "Synthetic cancellation" });
    expect(await sheet()).toMatchObject({ creditedDays: 1, remoteDays: 1 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: false, approvedWfhPeriods: ["FULL_DAY"] });
    await changeLeaveRequest(manager, { requestId: request.id, action: "APPROVE_CANCEL" });
    expect(await sheet()).toMatchObject({ creditedDays: 0, remoteDays: 0, totalHours: 8 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: true, approvedWfhPeriods: [] });
  });

  it("recognizes outside work when a manager explicitly accepts attendance without WFH approval", async () => {
    await createWfh(); await createLog();
    expect(await decideAttendanceAdjustmentAction({ userId: ownerId, date, decision: "APPROVED", checkIn: "08:00", checkOut: "17:00", reason: "Synthetic approved outside work" })).toMatchObject({ success: true });
    expect(await sheet()).toMatchObject({ creditedDays: 1, presentDays: 1, remoteDays: 0 });
    expect(await mobile()).toMatchObject({ isFlaggedLocation: true, requiresLocationReview: false, approvedWfhPeriods: [] });
    const daily = await getDailyAttendanceAction(date);
    expect(daily.success && daily.data.rows.find(row => row.userId === ownerId)?.requiresReview).toBe(false);
  });

  it("keeps an explicit attendance rejection at zero even when WFH was approved", async () => {
    await createWfh("APPROVED"); await createLog();
    expect(await decideAttendanceAdjustmentAction({ userId: ownerId, date, decision: "REJECTED", reason: "Synthetic rejected attendance evidence" })).toMatchObject({ success: true });
    expect(await sheet()).toMatchObject({ creditedDays: 0, remoteDays: 0 });
  });

  it("does not apply another employee's, another date's or an excluded working date's WFH", async () => {
    await createWfh("APPROVED", otherId);
    await createWfh("APPROVED", ownerId, "2098-05-07");
    await createWfh("APPROVED", ownerId, date, ["2098-05-07"]);
    await createLog();
    expect(await sheet()).toMatchObject({ creditedDays: 0, remoteDays: 0 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: true, approvedWfhPeriods: [] });
  });

  it("keeps office work valid while WFH is pending and still requires check-out for approved WFH", async () => {
    const request = await createWfh(); await createLog(false);
    expect(await sheet()).toMatchObject({ creditedDays: 1, presentDays: 1, remoteDays: 0 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: false, approvedWfhPeriods: [] });
    await prisma.leaveRequest.update({ where: { id: request.id }, data: { status: "APPROVED" } });
    await prisma.timekeepingLog.update({ where: { userId_date: { userId: ownerId, date } }, data: { checkOutTime: null, isFlaggedLocation: true } });
    expect(await sheet()).toMatchObject({ creditedDays: 0, remoteDays: 0 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: false, approvedWfhPeriods: ["FULL_DAY"] });
  });

  it.each([
    ["MORNING", "08:00", "17:00", 0.5, true],
    ["AFTERNOON", "08:00", "17:00", 0.5, true],
    ["MORNING", "08:00", "12:00", 0.5, false],
    ["AFTERNOON", "13:00", "17:00", 0.5, false],
    ["MORNING", "13:00", "17:00", 0, true],
    ["AFTERNOON", "08:00", "12:00", 0, true],
    ["MORNING", "10:00", "15:00", 0.25, true],
    ["AFTERNOON", "10:00", "15:00", 0.25, true],
  ] as const)("recognizes only %s WFH from %s–%s consistently on Web and Mobile", async (period, start, end, expectedCredit, needsLocationReview) => {
    const request = await createWfh("APPROVED");
    await prisma.leaveRequest.update({ where: { id: request.id }, data: { period, daysCount: 0.5 } });
    const log = await createLog();
    await prisma.timekeepingLog.update({ where: { id: log.id }, data: { checkInTime: time(start), checkOutTime: time(end) } });
    expect(await sheet()).toMatchObject({ creditedDays: expectedCredit, remoteDays: expectedCredit, presentDays: 0 });
    expect(await mobile()).toMatchObject({ approvedWfhPeriods: [period], requiresLocationReview: needsLocationReview });
    const history = await mobile(`history?month=${month}`);
    expect(history.summary).toMatchObject({ creditedDays: expectedCredit, remoteDays: expectedCredit, presentDays: 0 });
    const daily = await getDailyAttendanceAction(date);
    expect(daily.success && daily.data.rows.find(row => row.userId === ownerId)?.requiresReview).toBe(needsLocationReview);
    vi.mocked(getActor).mockResolvedValue(owner);
    const web = await getMonthlyTimesheetAction(month, "self");
    expect(web.success && web.data.rows[0].creditedDays).toBe(expectedCredit);
  });

  it("keeps the remaining half available for verified office work or explicit HR review", async () => {
    const request = await createWfh("APPROVED");
    await prisma.leaveRequest.update({ where: { id: request.id }, data: { period: "MORNING", daysCount: 0.5 } });
    const log = await createLog(false);
    expect(await sheet()).toMatchObject({ creditedDays: 1, remoteDays: 0.5, presentDays: 0.5 });
    await prisma.timekeepingLog.update({ where: { id: log.id }, data: { isFlaggedLocation: true } });
    expect(await sheet()).toMatchObject({ creditedDays: 0.5, presentDays: 0 });
    expect(await decideAttendanceAdjustmentAction({ userId: ownerId, date, decision: "APPROVED", checkIn: "08:00", checkOut: "17:00", reason: "Synthetic verified remaining office half" })).toMatchObject({ success: true });
    expect(await sheet()).toMatchObject({ creditedDays: 1, remoteDays: 0.5, presentDays: 0.5 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: false });
  });

  it("combines two WFH halves but never grants work without check-out", async () => {
    for (const period of ["MORNING", "AFTERNOON"] as const) {
      const request = await createWfh("APPROVED");
      await prisma.leaveRequest.update({ where: { id: request.id }, data: { period, daysCount: 0.5 } });
    }
    const log = await createLog();
    expect(await sheet()).toMatchObject({ creditedDays: 1, remoteDays: 1, presentDays: 0 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: false });
    await prisma.timekeepingLog.update({ where: { id: log.id }, data: { checkOutTime: null } });
    expect(await sheet()).toMatchObject({ creditedDays: 0, remoteDays: 0 });
  });

  it("recalculates only the affected WFH half after approval and cancellation", async () => {
    const request = await createWfh();
    await prisma.leaveRequest.update({ where: { id: request.id }, data: { period: "MORNING", daysCount: 0.5 } });
    await createLog();
    expect(await sheet()).toMatchObject({ creditedDays: 0 });
    await decideLeaveRequest(manager, { requestId: request.id, status: "APPROVED" });
    expect(await sheet()).toMatchObject({ creditedDays: 0.5, remoteDays: 0.5, presentDays: 0 });
    await changeLeaveRequest(owner, { requestId: request.id, action: "REQUEST_CANCEL", reason: "Synthetic half-day cancellation" });
    expect(await sheet()).toMatchObject({ creditedDays: 0.5 });
    await changeLeaveRequest(manager, { requestId: request.id, action: "APPROVE_CANCEL" });
    expect(await sheet()).toMatchObject({ creditedDays: 0, remoteDays: 0 });
    expect(await mobile()).toMatchObject({ requiresLocationReview: true, approvedWfhPeriods: [] });
  });
});
