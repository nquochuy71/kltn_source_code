import { describe, expect, it } from "vitest";
import { attendanceWarning, attendanceWfhLabel } from "../../../../../kltn_mobile/src/utils/attendance-display";
import type { AttendanceToday } from "../../../../../kltn_mobile/src/utils/types";

const today: AttendanceToday = {
  date: "2026-11-02", serverNow: "2026-11-02T10:00:00Z", attendanceEnabled: true,
  nextAction: null, unavailableReason: null, checkInTime: "2026-11-02T01:00:00Z", checkOutTime: "2026-11-02T10:00:00Z",
  checkInLocationName: "Outside office", checkOutLocationName: "Outside office",
  isLate: false, isEarlyLeave: false, isFlaggedLocation: true, status: "FLAGGED", workHours: 8,
  calendarDay: { isWorkingDay: true, label: null }, policy: null,
};

describe("mobile attendance approval display", () => {
  it("uses the server's effective location decision even though GPS is physically outside", () => {
    expect(attendanceWarning({ ...today, approvedWfhPeriods: ["FULL_DAY"], requiresLocationReview: false })).toBeNull();
    expect(attendanceWfhLabel({ ...today, approvedWfhPeriods: ["FULL_DAY"] })).toBe("Làm việc từ xa · Cả ngày · Đã được duyệt");
  });

  it("keeps the warning for unapproved work and supports an older backend conservatively", () => {
    expect(attendanceWarning({ ...today, requiresLocationReview: true })).toContain("chưa được công nhận");
    expect(attendanceWarning(today)).toContain("chưa được chấp thuận");
    expect(attendanceWfhLabel(today)).toBeNull();
    expect(attendanceWfhLabel({ ...today, approvedWfhPeriods: [] })).toBeNull();
  });

  it("does not hide early departure when WFH authorizes the location", () => {
    expect(attendanceWarning({ ...today, requiresLocationReview: false, isEarlyLeave: true })).toContain("về sớm");
  });

  it("explains that only work outside the approved half still needs location review", () => {
    expect(attendanceWarning({ ...today, approvedWfhPeriods: ["MORNING"], requiresLocationReview: true })).toContain("ngoài buổi này");
    expect(attendanceWarning({ ...today, approvedWfhPeriods: ["MORNING"], requiresLocationReview: false })).toBeNull();
  });

  it.each([
    [["MORNING"], "Buổi sáng"], [["AFTERNOON"], "Buổi chiều"], [["MORNING", "AFTERNOON"], "Cả ngày"],
  ] as const)("shows the approved WFH periods %j", (periods, label) => {
    expect(attendanceWfhLabel({ ...today, approvedWfhPeriods: [...periods] })).toContain(label);
  });
});
