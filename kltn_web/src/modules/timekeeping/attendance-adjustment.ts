import { attendanceWorkHours, type AttendanceWorkSchedule } from "./attendance-work-time";

export type AttendanceIssueCode =
  | "MISSING_CHECK_IN"
  | "MISSING_CHECK_OUT"
  | "OUTSIDE_GEOFENCE"
  | "EARLY_LEAVE";

export type AttendanceReviewDecision = "APPROVED" | "REJECTED";

export function requiresAttendanceLocationReview(input: {
  isFlaggedLocation: boolean;
  approvedRequestCode?: string | null;
  approvedWfhCoversAttendance?: boolean;
  reviewDecision?: AttendanceReviewDecision | null;
}): boolean {
  const authorizedWfh = input.approvedRequestCode === "WFH" && (input.approvedWfhCoversAttendance ?? true);
  return input.isFlaggedLocation && !authorizedWfh && input.reviewDecision !== "APPROVED";
}

export const ATTENDANCE_ISSUE_LABELS: Record<AttendanceIssueCode, string> = {
  MISSING_CHECK_IN: "Thiếu check-in",
  MISSING_CHECK_OUT: "Thiếu check-out",
  OUTSIDE_GEOFENCE: "Ngoài phạm vi",
  EARLY_LEAVE: "Về sớm",
};

export function collectAttendanceIssues(input: {
  selectedDate: string;
  today: string;
  isWorkingDay: boolean;
  hasApprovedRequest: boolean;
  approvedRequestCode?: string | null;
  approvedWfhCoversAttendance?: boolean;
  log?: {
    hasCheckIn: boolean;
    hasCheckOut: boolean;
    isFlaggedLocation: boolean;
    isEarlyLeave: boolean;
  } | null;
}): AttendanceIssueCode[] {
  if (!input.isWorkingDay || input.selectedDate > input.today) return [];

  if (!input.log?.hasCheckIn) {
    const approvedAbsence = input.hasApprovedRequest && input.approvedRequestCode !== "WFH";
    if (approvedAbsence || input.selectedDate === input.today) return [];
    return ["MISSING_CHECK_IN"];
  }

  const issues: AttendanceIssueCode[] = [];
  if (requiresAttendanceLocationReview({ isFlaggedLocation: input.log.isFlaggedLocation, approvedRequestCode: input.approvedRequestCode,
    approvedWfhCoversAttendance: input.approvedWfhCoversAttendance })) issues.push("OUTSIDE_GEOFENCE");
  if (!input.log.hasCheckOut && input.selectedDate < input.today) issues.push("MISSING_CHECK_OUT");
  if (input.log.isEarlyLeave) issues.push("EARLY_LEAVE");
  return issues;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function calculateAdjustedAttendance(input: {
  date: string;
  checkIn: string;
  checkOut?: string | null;
  lateThreshold: string;
  standardCheckOut: string;
  maxWorkHoursPerDay: number;
  lunchBreakStart?: string;
  lunchBreakEnd?: string;
  lunchBreakDuration?: number;
}) {
  if (!TIME_PATTERN.test(input.checkIn) || (input.checkOut && !TIME_PATTERN.test(input.checkOut))) {
    return { success: false as const, error: "Giờ check-in/check-out không hợp lệ." };
  }

  const checkInTime = new Date(`${input.date}T${input.checkIn}:00+07:00`);
  const checkOutTime = input.checkOut ? new Date(`${input.date}T${input.checkOut}:00+07:00`) : null;
  if (Number.isNaN(checkInTime.getTime()) || (checkOutTime && Number.isNaN(checkOutTime.getTime()))) {
    return { success: false as const, error: "Ngày hoặc giờ điều chỉnh không hợp lệ." };
  }
  if (checkOutTime && checkOutTime <= checkInTime) {
    return { success: false as const, error: "Giờ check-out phải sau giờ check-in." };
  }

  const schedule: AttendanceWorkSchedule = {
    standardCheckIn: "08:00", standardCheckOut: input.standardCheckOut,
    lunchBreakStart: input.lunchBreakStart ?? "12:00", lunchBreakEnd: input.lunchBreakEnd ?? "13:00",
    lunchBreakDuration: input.lunchBreakDuration ?? 1, maxWorkHoursPerDay: input.maxWorkHoursPerDay,
  };
  const workHours = checkOutTime ? attendanceWorkHours(input.date, checkInTime, checkOutTime, schedule) : 0;
  return {
    success: true as const,
    data: {
      checkInTime,
      checkOutTime,
      isLate: input.checkIn > input.lateThreshold,
      isEarlyLeave: Boolean(input.checkOut && input.checkOut < input.standardCheckOut),
      workHours,
    },
  };
}
