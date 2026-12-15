import type { ApprovedDailyRequest } from "./daily-attendance";
import { attendanceWfhCoverage, type AttendanceWorkSchedule } from "./attendance-work-time";

export type ApprovedLeaveDay = ApprovedDailyRequest & { label: string };
const priority = (item: ApprovedDailyRequest) => item.code === "WFH" ? 3 : item.workCredit > 0 ? 2 : 1;

// Shared by the daily HR screen and the monthly Web/Mobile timesheet.
export function mergeApprovedLeaveDay(current: ApprovedLeaveDay | undefined, input: {
  code: string; label: string; workCredit: number; period?: string;
}): ApprovedLeaveDay {
  const half = input.period === "MORNING" || input.period === "AFTERNOON";
  const candidate: ApprovedLeaveDay = { code: input.code, workCredit: input.workCredit,
    label: input.label + (half ? input.period === "MORNING" ? " · Buổi sáng (0,5 ngày)" : " · Buổi chiều (0,5 ngày)" : ""),
    ...(half ? { portions: [{ code: input.code, workCredit: input.workCredit, fraction: 0.5, period: input.period }] } : {}) };
  if (!current) return candidate;
  if (current.portions && candidate.portions) {
    const portions = [...current.portions, ...candidate.portions];
    return { code: priority(candidate) > priority(current) ? candidate.code : current.code, label: current.label + "; " + candidate.label,
      workCredit: portions.reduce((sum, part) => sum + part.fraction * part.workCredit, 0), portions };
  }
  // Historical full-day requests retain precedence over any overlapping half.
  if (!current.portions && candidate.portions) return current;
  if (current.portions && !candidate.portions) return candidate;
  return priority(candidate) > priority(current) ? candidate : current;
}

export function approvedLeaveWfhCoverage(date: string, log: { checkInTime: Date | null; checkOutTime: Date | null } | null | undefined,
  schedule: AttendanceWorkSchedule, request: ApprovedDailyRequest | null | undefined) {
  const periods = request?.code !== "WFH" ? [] : request.portions
    ? request.portions.filter(part => part.code === "WFH").map(part => part.period ?? "") : ["FULL_DAY"];
  return attendanceWfhCoverage(date, log?.checkInTime ?? null, log?.checkOutTime ?? null, schedule, periods);
}
