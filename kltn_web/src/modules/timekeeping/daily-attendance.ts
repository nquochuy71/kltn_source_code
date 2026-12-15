import { requiresAttendanceLocationReview } from "./attendance-adjustment";
import type { WfhAttendanceCoverage } from "./attendance-work-time";

export type DailyAttendanceStatus =
  | "ON_TIME"
  | "LATE"
  | "NEEDS_REVIEW"
  | "REJECTED"
  | "WFH_APPROVED"
  | "PAID_LEAVE"
  | "OTHER_LEAVE"
  | "DAY_OFF"
  | "ABSENT"
  | "NOT_CHECKED_IN"
  | "NOT_DUE";

export type DailyAttendanceSource = "GPS_AUTO" | "WEB" | "MANUAL_ADJUSTMENT" | "APPROVED_REQUEST" | "NONE";
export type DailyWorkMode = "OFFICE" | "OUTSIDE_GEOFENCE" | "WFH" | "LEAVE" | "NONE";

export type ApprovedDailyRequest = {
  code: string;
  workCredit: number;
  portions?: Array<{ code: string; workCredit: number; fraction: number; period?: string }>;
};

export type DailyAttendancePolicyInput = {
  selectedDate: string;
  today: string;
  isWorkingDay: boolean;
  isCalendarDayOff?: boolean;
  log?: {
    hasCheckIn: boolean;
    hasCheckOut: boolean;
    isLate: boolean;
    isEarlyLeave: boolean;
    isFlaggedLocation: boolean;
    autoCheckIn: boolean;
  } | null;
  approvedRequest?: ApprovedDailyRequest | null;
  reviewDecision?: "APPROVED" | "REJECTED" | null;
  hasUnresolvedIssue?: boolean;
  wfhCoverage?: WfhAttendanceCoverage;
};

export type DailyAttendancePolicyResult = {
  status: DailyAttendanceStatus;
  source: DailyAttendanceSource;
  workMode: DailyWorkMode;
};

export type DailyAttendanceCreditKind = "OFFICE" | "WFH" | "PAID_LEAVE" | "OTHER_LEAVE" | "CALENDAR" | "NONE";

export type DailyAttendanceCreditResult = {
  creditedDays: number;
  kind: DailyAttendanceCreditKind;
  officeCredit?: number;
  remoteCredit?: number;
  paidLeaveCredit?: number;
  otherLeaveDays?: number;
  absentFraction?: number;
};

/**
 * Resolves one employee/day into a truthful attendance state.
 * A real check-in takes priority, while an approved WFH request changes its
 * work mode from office to remote. Company calendar days remain days off,
 * including when older attendance evidence exists for that day.
 */
export function resolveDailyAttendance(input: DailyAttendancePolicyInput): DailyAttendancePolicyResult {
  if (!input.isWorkingDay && input.isCalendarDayOff) {
    return { status: "DAY_OFF", source: "NONE", workMode: "NONE" };
  }
  const log = input.log;
  const hasPaidPortion = input.approvedRequest?.portions?.some(part => part.code !== "WFH" && part.workCredit > 0);
  const isApprovedWfh = input.approvedRequest?.code === "WFH" && (!hasPaidPortion || Boolean(log?.hasCheckIn));
  if (input.reviewDecision === "REJECTED") {
    return { status: "REJECTED", source: "MANUAL_ADJUSTMENT", workMode: "NONE" };
  }
  if (log?.hasCheckIn) {
    const hasUnresolvedIssue = input.hasUnresolvedIssue
      ?? (requiresAttendanceLocationReview({ isFlaggedLocation: log.isFlaggedLocation,
        approvedRequestCode: input.approvedRequest?.code,
        approvedWfhCoversAttendance: input.wfhCoverage?.coversAttendance ?? !input.approvedRequest?.portions,
        reviewDecision: input.reviewDecision }) || (log.isEarlyLeave && !input.reviewDecision));
    if (isApprovedWfh) {
      return {
        status: hasUnresolvedIssue ? "NEEDS_REVIEW" : "WFH_APPROVED",
        source: input.reviewDecision === "APPROVED" ? "MANUAL_ADJUSTMENT" : log.autoCheckIn ? "GPS_AUTO" : "WEB",
        workMode: "WFH",
      };
    }
    return {
      status: hasUnresolvedIssue ? "NEEDS_REVIEW" : log.isLate ? "LATE" : "ON_TIME",
      source: input.reviewDecision === "APPROVED" ? "MANUAL_ADJUSTMENT" : log.autoCheckIn ? "GPS_AUTO" : "WEB",
      workMode: log.isFlaggedLocation ? "OUTSIDE_GEOFENCE" : "OFFICE",
    };
  }

  if (!input.isWorkingDay) {
    return { status: "DAY_OFF", source: "NONE", workMode: "NONE" };
  }

  if (isApprovedWfh) {
    if (input.selectedDate > input.today) {
      return { status: "NOT_DUE", source: "APPROVED_REQUEST", workMode: "WFH" };
    }
    if (input.selectedDate === input.today) {
      return { status: "NOT_CHECKED_IN", source: "APPROVED_REQUEST", workMode: "WFH" };
    }
    return { status: "ABSENT", source: "APPROVED_REQUEST", workMode: "WFH" };
  }

  if (input.approvedRequest) {
    return {
      status: input.approvedRequest.workCredit > 0 ? "PAID_LEAVE" : "OTHER_LEAVE",
      source: "APPROVED_REQUEST",
      workMode: "LEAVE",
    };
  }

  if (input.selectedDate > input.today) {
    return { status: "NOT_DUE", source: "NONE", workMode: "NONE" };
  }
  if (input.selectedDate === input.today) {
    return { status: "NOT_CHECKED_IN", source: "NONE", workMode: "NONE" };
  }
  return { status: "ABSENT", source: "NONE", workMode: "NONE" };
}

/**
 * Calculates credited work for one scheduled employee/day.
 * An approved WFH request authorizes the location only; unlike paid leave,
 * it creates credit only after both check-in and check-out were recorded.
 */
export function resolveDailyAttendanceCredit(input: {
  isWorkingDay: boolean;
  calendarWorkCredit?: number;
  log?: { hasCheckIn: boolean; hasCheckOut: boolean; workedFraction: number; isFlaggedLocation: boolean } | null;
  approvedRequest?: ApprovedDailyRequest | null;
  reviewDecision?: "APPROVED" | "REJECTED" | null;
  wfhCoverage?: WfhAttendanceCoverage;
}): DailyAttendanceCreditResult {
  // Calendar benefits do not require a check-in and must not be added twice
  // through an overlapping personal request or an old attendance adjustment.
  if (!input.isWorkingDay) {
    const value = input.calendarWorkCredit ?? 0;
    const creditedDays = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
    return { creditedDays, kind: creditedDays > 0 ? "CALENDAR" : "NONE" };
  }
  if (input.reviewDecision === "REJECTED") {
    return { creditedDays: 0, kind: "NONE" };
  }

  // Keep the original evidence, but do not recognize work at an unauthorized
  // location until WFH or an attendance review authorizes it. Paid leave credit
  // remains independent of the attendance portion below.
  const locationPending = requiresAttendanceLocationReview({
    isFlaggedLocation: input.log?.isFlaggedLocation ?? false,
    approvedRequestCode: input.approvedRequest?.code,
    approvedWfhCoversAttendance: input.wfhCoverage?.coversAttendance ?? !input.approvedRequest?.portions,
    reviewDecision: input.reviewDecision,
  });
  const completed = Boolean(input.log?.hasCheckIn && input.log.hasCheckOut);
  const workedFraction = completed ? Math.min(1, Math.max(0, input.log?.workedFraction ?? 0)) : 0;

  if (input.approvedRequest?.portions) {
    const portions = input.approvedRequest.portions;
    const occupied = Math.min(1, portions.reduce((sum, part) => sum + part.fraction, 0));
    const paidLeaveCredit = portions.filter(part => part.code !== "WFH").reduce((sum, part) => sum + part.fraction * part.workCredit, 0);
    const remotePortions = portions.filter(part => part.code === "WFH");
    const remoteFraction = remotePortions.reduce((sum, part) => sum + part.fraction, 0);
    const remoteWorked = Math.min(workedFraction, input.wfhCoverage?.workedFraction ?? workedFraction, remoteFraction);
    const remoteCredit = remoteFraction ? remoteWorked * remotePortions.reduce((sum, part) => sum + part.fraction * part.workCredit, 0) / remoteFraction : 0;
    const officeLocationAllowed = !input.log?.isFlaggedLocation || input.reviewDecision === "APPROVED";
    const officeCredit = officeLocationAllowed ? Math.min(Math.max(0, workedFraction - remoteWorked), Math.max(0, 1 - occupied)) : 0;
    const otherLeaveDays = portions.filter(part => part.code !== "WFH" && part.workCredit === 0).reduce((sum, part) => sum + part.fraction, 0);
    const absentFraction = Math.max(0, 1 - occupied - officeCredit + remoteFraction - remoteWorked);
    return { creditedDays: Math.min(1, paidLeaveCredit + remoteCredit + officeCredit),
      kind: remoteCredit > 0 ? "WFH" : officeCredit > 0 ? "OFFICE" : paidLeaveCredit > 0 ? "PAID_LEAVE" : otherLeaveDays > 0 ? "OTHER_LEAVE" : "NONE",
      officeCredit, remoteCredit, paidLeaveCredit, otherLeaveDays, absentFraction };
  }

  if (input.approvedRequest?.code === "WFH") {
    return {
      creditedDays: locationPending ? 0 : workedFraction * input.approvedRequest.workCredit,
      kind: completed && !locationPending ? "WFH" : "NONE",
      absentFraction: locationPending ? 1 : 1 - workedFraction,
    };
  }

  if (input.log?.hasCheckIn) {
    return {
      creditedDays: locationPending ? 0 : workedFraction,
      kind: completed && !locationPending ? "OFFICE" : "NONE",
      absentFraction: locationPending ? 1 : 1 - workedFraction,
    };
  }

  if (input.approvedRequest) {
    return input.approvedRequest.workCredit > 0
      ? { creditedDays: input.approvedRequest.workCredit, kind: "PAID_LEAVE" }
      : { creditedDays: 0, kind: "OTHER_LEAVE" };
  }

  return { creditedDays: 0, kind: "NONE" };
}
