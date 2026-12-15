import { describe, expect, it } from "vitest";
import { calculateAdjustedAttendance, collectAttendanceIssues } from "../attendance-adjustment";

describe("attendance adjustment policy", () => {
  it("marks a past working day without check-in for review", () => {
    expect(collectAttendanceIssues({
      selectedDate: "2026-09-12",
      today: "2026-09-14",
      isWorkingDay: true,
      hasApprovedRequest: false,
      log: null,
    })).toEqual(["MISSING_CHECK_IN"]);
  });

  it("does not flag an approved leave or a future date", () => {
    expect(collectAttendanceIssues({
      selectedDate: "2026-09-12",
      today: "2026-09-14",
      isWorkingDay: true,
      hasApprovedRequest: true,
      log: null,
    })).toEqual([]);
    expect(collectAttendanceIssues({
      selectedDate: "2026-09-15",
      today: "2026-09-14",
      isWorkingDay: true,
      hasApprovedRequest: false,
      log: null,
    })).toEqual([]);
  });

  it("requires WFH attendance but ignores the office geofence after approval", () => {
    expect(collectAttendanceIssues({
      selectedDate: "2026-09-12",
      today: "2026-09-14",
      isWorkingDay: true,
      hasApprovedRequest: true,
      approvedRequestCode: "WFH",
      log: null,
    })).toEqual(["MISSING_CHECK_IN"]);
    expect(collectAttendanceIssues({
      selectedDate: "2026-09-12",
      today: "2026-09-14",
      isWorkingDay: true,
      hasApprovedRequest: true,
      approvedRequestCode: "WFH",
      log: {
        hasCheckIn: true,
        hasCheckOut: true,
        isFlaggedLocation: true,
        isEarlyLeave: false,
      },
    })).toEqual([]);
  });

  it("collects all anomalies from an existing log", () => {
    expect(collectAttendanceIssues({
      selectedDate: "2026-09-12",
      today: "2026-09-14",
      isWorkingDay: true,
      hasApprovedRequest: false,
      log: {
        hasCheckIn: true,
        hasCheckOut: false,
        isFlaggedLocation: true,
        isEarlyLeave: true,
      },
    })).toEqual(["OUTSIDE_GEOFENCE", "MISSING_CHECK_OUT", "EARLY_LEAVE"]);
  });

  it("flags work outside the approved WFH half for review", () => {
    expect(collectAttendanceIssues({ selectedDate: "2026-09-12", today: "2026-09-14", isWorkingDay: true,
      hasApprovedRequest: true, approvedRequestCode: "WFH", approvedWfhCoversAttendance: false,
      log: { hasCheckIn: true, hasCheckOut: true, isFlaggedLocation: true, isEarlyLeave: false } }))
      .toEqual(["OUTSIDE_GEOFENCE"]);
  });

  it("calculates corrected times in Vietnam timezone", () => {
    const result = calculateAdjustedAttendance({
      date: "2026-09-14",
      checkIn: "08:45",
      checkOut: "16:30",
      lateThreshold: "08:30",
      standardCheckOut: "17:00",
      maxWorkHoursPerDay: 8,
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.checkInTime.toISOString()).toBe("2026-09-14T01:45:00.000Z");
    expect(result.data.checkOutTime?.toISOString()).toBe("2026-09-14T09:30:00.000Z");
    expect(result.data.isLate).toBe(true);
    expect(result.data.isEarlyLeave).toBe(true);
    expect(result.data.workHours).toBe(6.75);
  });

  it("rejects a check-out before check-in", () => {
    expect(calculateAdjustedAttendance({
      date: "2026-09-14",
      checkIn: "09:00",
      checkOut: "08:00",
      lateThreshold: "08:30",
      standardCheckOut: "17:00",
      maxWorkHoursPerDay: 8,
    })).toEqual({ success: false, error: "Giờ check-out phải sau giờ check-in." });
  });
});
