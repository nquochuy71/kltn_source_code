import { describe, expect, it } from "vitest";
import { resolveDailyAttendance, resolveDailyAttendanceCredit } from "../daily-attendance";

const base = {
  selectedDate: "2026-09-12",
  today: "2026-09-13",
  isWorkingDay: true,
};

describe("daily attendance policy", () => {
  it("classifies a real check-in as WFH when the request was approved", () => {
    expect(resolveDailyAttendance({
      ...base,
      log: { hasCheckIn: true, hasCheckOut: true, isLate: true, isEarlyLeave: false, isFlaggedLocation: false, autoCheckIn: false },
      approvedRequest: { code: "WFH", workCredit: 1 },
    })).toEqual({ status: "WFH_APPROVED", source: "WEB", workMode: "WFH" });
  });

  it("flags a check-in outside the company geofence for review", () => {
    expect(resolveDailyAttendance({
      ...base,
      log: { hasCheckIn: true, hasCheckOut: true, isLate: false, isEarlyLeave: false, isFlaggedLocation: true, autoCheckIn: true },
    })).toEqual({ status: "NEEDS_REVIEW", source: "GPS_AUTO", workMode: "OUTSIDE_GEOFENCE" });
  });

  it("marks a past check-in without check-out as needing review", () => {
    expect(resolveDailyAttendance({
      ...base,
      log: { hasCheckIn: true, hasCheckOut: false, isLate: false, isEarlyLeave: false, isFlaggedLocation: false, autoCheckIn: false },
      hasUnresolvedIssue: true,
    })).toEqual({ status: "NEEDS_REVIEW", source: "WEB", workMode: "OFFICE" });
  });

  it("resolves approved and rejected attendance reviews", () => {
    const flaggedLog = { hasCheckIn: true, hasCheckOut: true, isLate: false, isEarlyLeave: false, isFlaggedLocation: true, autoCheckIn: true };
    expect(resolveDailyAttendance({
      ...base,
      log: flaggedLog,
      reviewDecision: "APPROVED",
      hasUnresolvedIssue: false,
    })).toEqual({ status: "ON_TIME", source: "MANUAL_ADJUSTMENT", workMode: "OUTSIDE_GEOFENCE" });
    expect(resolveDailyAttendance({
      ...base,
      log: flaggedLog,
      reviewDecision: "REJECTED",
    })).toEqual({ status: "REJECTED", source: "MANUAL_ADJUSTMENT", workMode: "NONE" });
  });

  it("does not treat an approved WFH request without attendance as completed work", () => {
    expect(resolveDailyAttendance({
      ...base,
      approvedRequest: { code: "WFH", workCredit: 1 },
    })).toEqual({ status: "ABSENT", source: "APPROVED_REQUEST", workMode: "WFH" });
  });

  it("recognizes completed WFH attendance without applying the office geofence", () => {
    expect(resolveDailyAttendance({
      ...base,
      log: { hasCheckIn: true, hasCheckOut: true, isLate: false, isEarlyLeave: false, isFlaggedLocation: true, autoCheckIn: true },
      approvedRequest: { code: "WFH", workCredit: 1 },
      hasUnresolvedIssue: false,
    })).toEqual({ status: "WFH_APPROVED", source: "GPS_AUTO", workMode: "WFH" });
  });

  it("does not turn leave on a non-working date into attendance credit", () => {
    expect(resolveDailyAttendance({
      ...base,
      isWorkingDay: false,
      approvedRequest: { code: "ANNUAL", workCredit: 1 },
    })).toEqual({ status: "DAY_OFF", source: "NONE", workMode: "NONE" });
  });

  it("marks an early check-out as needing review", () => {
    expect(resolveDailyAttendance({
      ...base,
      log: {
        hasCheckIn: true,
        hasCheckOut: true,
        isLate: false,
        isEarlyLeave: true,
        isFlaggedLocation: false,
        autoCheckIn: false,
      },
    })).toEqual({ status: "NEEDS_REVIEW", source: "WEB", workMode: "OFFICE" });
  });

  it("distinguishes past absence, today not checked in, and a future date", () => {
    expect(resolveDailyAttendance(base).status).toBe("ABSENT");
    expect(resolveDailyAttendance({ ...base, selectedDate: base.today }).status).toBe("NOT_CHECKED_IN");
    expect(resolveDailyAttendance({ ...base, selectedDate: "2026-09-14" }).status).toBe("NOT_DUE");
  });

  it("credits WFH only after both check-in and check-out", () => {
    const approvedRequest = { code: "WFH", workCredit: 1 };
    expect(resolveDailyAttendanceCredit({
      isWorkingDay: true,
      approvedRequest,
      log: null,
    })).toEqual({ creditedDays: 0, kind: "NONE", absentFraction: 1 });
    expect(resolveDailyAttendanceCredit({
      isWorkingDay: true,
      approvedRequest,
      log: { hasCheckIn: true, hasCheckOut: false, workedFraction: 0, isFlaggedLocation: false },
    })).toEqual({ creditedDays: 0, kind: "NONE", absentFraction: 1 });
    expect(resolveDailyAttendanceCredit({
      isWorkingDay: true,
      approvedRequest,
      log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 1, isFlaggedLocation: false },
    })).toEqual({ creditedDays: 1, kind: "WFH", absentFraction: 0 });
  });

  it("credits office attendance only after check-out and keeps paid leave unchanged", () => {
    expect(resolveDailyAttendanceCredit({
      isWorkingDay: true,
      log: { hasCheckIn: true, hasCheckOut: false, workedFraction: 0, isFlaggedLocation: false },
    })).toEqual({ creditedDays: 0, kind: "NONE", absentFraction: 1 });
    expect(resolveDailyAttendanceCredit({
      isWorkingDay: true,
      log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 1, isFlaggedLocation: false },
    })).toEqual({ creditedDays: 1, kind: "OFFICE", absentFraction: 0 });
    expect(resolveDailyAttendanceCredit({
      isWorkingDay: true,
      approvedRequest: { code: "ANNUAL", workCredit: 1 },
    })).toEqual({ creditedDays: 1, kind: "PAID_LEAVE" });
  });

  it("uses the worked fraction instead of treating every completed log as a full day", () => {
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 7 / 8, isFlaggedLocation: false } }))
      .toEqual({ creditedDays: 0.875, kind: "OFFICE", absentFraction: 0.125 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest: { code: "WFH", workCredit: 1 }, log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 5 / 8, isFlaggedLocation: false } }))
      .toEqual({ creditedDays: 0.625, kind: "WFH", absentFraction: 0.375 });
  });

  it("combines half-day leave and attendance without paying an unpaid half", () => {
    const approvedRequest = { code: "ANNUAL", workCredit: 1, portions: [{ code: "ANNUAL", workCredit: 1, fraction: 0.5 }] };
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest })).toMatchObject({ creditedDays: 0.5, paidLeaveCredit: 0.5, absentFraction: 0.5 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest, log: { hasCheckIn: true, hasCheckOut: false, workedFraction: 0, isFlaggedLocation: false } })).toMatchObject({ creditedDays: 0.5, officeCredit: 0 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest, log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 1, isFlaggedLocation: false } })).toMatchObject({ creditedDays: 1, officeCredit: 0.5, paidLeaveCredit: 0.5 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest, log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 3 / 8, isFlaggedLocation: false } })).toMatchObject({ creditedDays: 0.875, officeCredit: 0.375, paidLeaveCredit: 0.5, absentFraction: 0.125 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest: { code: "UNPAID", workCredit: 0, portions: [{ code: "UNPAID", workCredit: 0, fraction: 0.5 }] }, log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 1, isFlaggedLocation: false } })).toMatchObject({ creditedDays: 0.5, officeCredit: 0.5, otherLeaveDays: 0.5 });
  });

  it("requires attendance for the WFH half while preserving paid leave credit for the other half", () => {
    const approvedRequest = { code: "WFH", workCredit: 1, portions: [{ code: "WFH", workCredit: 1, fraction: 0.5 }, { code: "ANNUAL", workCredit: 1, fraction: 0.5 }] };
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest })).toMatchObject({ creditedDays: 0.5, remoteCredit: 0, paidLeaveCredit: 0.5 });
    expect(resolveDailyAttendance({ ...base, approvedRequest }).status).toBe("PAID_LEAVE");
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest, log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 1, isFlaggedLocation: false } })).toMatchObject({ creditedDays: 1, remoteCredit: 0.5, officeCredit: 0, paidLeaveCredit: 0.5 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: false, approvedRequest }).creditedDays).toBe(0);
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, approvedRequest, reviewDecision: "REJECTED" }).creditedDays).toBe(0);
  });

  it("withholds work credit at an unapproved location while retaining worked time", () => {
    const log = { hasCheckIn: true, hasCheckOut: true, workedFraction: 7 / 8, isFlaggedLocation: true };
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log }))
      .toEqual({ creditedDays: 0, kind: "NONE", absentFraction: 1 });
    expect(log.workedFraction).toBe(7 / 8);
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log, reviewDecision: "APPROVED" }))
      .toEqual({ creditedDays: 0.875, kind: "OFFICE", absentFraction: 0.125 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log, approvedRequest: { code: "WFH", workCredit: 1 } }))
      .toEqual({ creditedDays: 0.875, kind: "WFH", absentFraction: 0.125 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log, reviewDecision: "REJECTED", approvedRequest: { code: "WFH", workCredit: 1 } }))
      .toEqual({ creditedDays: 0, kind: "NONE" });
  });

  it("preserves approved paid leave while withholding only unauthorized work", () => {
    expect(resolveDailyAttendanceCredit({
      isWorkingDay: true,
      log: { hasCheckIn: true, hasCheckOut: true, workedFraction: 0.5, isFlaggedLocation: true },
      approvedRequest: { code: "ANNUAL", workCredit: 1, portions: [{ code: "ANNUAL", workCredit: 1, fraction: 0.5 }] },
    })).toMatchObject({ creditedDays: 0.5, paidLeaveCredit: 0.5, officeCredit: 0, absentFraction: 0.5 });
  });

  it("does not turn half-day WFH into authorization for outside office work all day", () => {
    const log = { hasCheckIn: true, hasCheckOut: true, workedFraction: 1, isFlaggedLocation: true };
    const approvedRequest = { code: "WFH", workCredit: 1, portions: [{ code: "WFH", workCredit: 1, fraction: 0.5, period: "MORNING" }] };
    const wfhCoverage = { workedFraction: 0.5, coversAttendance: false };
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log, approvedRequest, wfhCoverage }))
      .toMatchObject({ creditedDays: 0.5, remoteCredit: 0.5, officeCredit: 0, absentFraction: 0.5 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log, approvedRequest, wfhCoverage, reviewDecision: "APPROVED" }))
      .toMatchObject({ creditedDays: 1, remoteCredit: 0.5, officeCredit: 0.5 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log: { ...log, isFlaggedLocation: false }, approvedRequest, wfhCoverage }))
      .toMatchObject({ creditedDays: 1, remoteCredit: 0.5, officeCredit: 0.5 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log: { ...log, hasCheckOut: false }, approvedRequest, wfhCoverage }).creditedDays).toBe(0);
  });

  it("does not credit the wrong WFH half or discard independently approved paid leave", () => {
    const log = { hasCheckIn: true, hasCheckOut: true, workedFraction: 0.5, isFlaggedLocation: true };
    const approvedRequest = { code: "WFH", workCredit: 1, portions: [{ code: "WFH", workCredit: 1, fraction: 0.5, period: "MORNING" }] };
    const wfhCoverage = { workedFraction: 0, coversAttendance: false };
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log, approvedRequest, wfhCoverage }))
      .toMatchObject({ creditedDays: 0, remoteCredit: 0, officeCredit: 0 });
    expect(resolveDailyAttendanceCredit({ isWorkingDay: true, log,
      approvedRequest: { ...approvedRequest, portions: [...approvedRequest.portions, { code: "ANNUAL", workCredit: 1, fraction: 0.5, period: "AFTERNOON" }] }, wfhCoverage }))
      .toMatchObject({ creditedDays: 0.5, remoteCredit: 0, paidLeaveCredit: 0.5, officeCredit: 0 });
  });
});
