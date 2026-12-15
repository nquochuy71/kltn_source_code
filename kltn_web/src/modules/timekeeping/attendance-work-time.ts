export type AttendanceWorkSchedule = {
  standardCheckIn: string;
  standardCheckOut: string;
  lunchBreakStart: string;
  lunchBreakEnd: string;
  lunchBreakDuration: number;
  maxWorkHoursPerDay: number;
};

export const DEFAULT_ATTENDANCE_WORK_SCHEDULE: AttendanceWorkSchedule = {
  standardCheckIn: "08:00",
  standardCheckOut: "17:00",
  lunchBreakStart: "12:00",
  lunchBreakEnd: "13:00",
  lunchBreakDuration: 1,
  maxWorkHoursPerDay: 8,
};

function dateTime(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+07:00`);
}

function overlapMinutes(start: Date, end: Date, otherStart: Date, otherEnd: Date): number {
  return Math.max(0, (Math.min(end.getTime(), otherEnd.getTime()) - Math.max(start.getTime(), otherStart.getTime())) / 60_000);
}

/** Completed check-in/out time, minus only the lunch interval actually crossed. */
export function attendanceWorkMinutes(date: string, checkIn: Date, checkOut: Date, schedule: AttendanceWorkSchedule): number {
  const elapsedMinutes = Math.max(0, (checkOut.getTime() - checkIn.getTime()) / 60_000);
  if (!elapsedMinutes || schedule.lunchBreakDuration <= 0) return elapsedMinutes;
  const lunchStart = dateTime(date, schedule.lunchBreakStart);
  const lunchEnd = dateTime(date, schedule.lunchBreakEnd);
  const lunchMinutes = Math.min(Math.max(0, schedule.lunchBreakDuration * 60), overlapMinutes(checkIn, checkOut, lunchStart, lunchEnd));
  return Math.max(0, elapsedMinutes - lunchMinutes);
}

/** The configured shift length after its configured lunch interval. */
export function scheduledWorkMinutes(date: string, schedule: AttendanceWorkSchedule): number {
  return attendanceWorkMinutes(date, dateTime(date, schedule.standardCheckIn), dateTime(date, schedule.standardCheckOut), schedule);
}

export function attendanceWorkHours(date: string, checkIn: Date, checkOut: Date, schedule: AttendanceWorkSchedule): number {
  const minutes = Math.min(attendanceWorkMinutes(date, checkIn, checkOut, schedule), Math.max(0, schedule.maxWorkHoursPerDay) * 60);
  return Math.round(minutes / 60 * 100) / 100;
}

/** A complete attendance earns its net worked time divided by the configured net shift time. */
export function attendanceWorkFraction(date: string, checkIn: Date, checkOut: Date, schedule: AttendanceWorkSchedule): number {
  const scheduledMinutes = scheduledWorkMinutes(date, schedule);
  if (scheduledMinutes <= 0) return 0;
  return Math.min(1, attendanceWorkMinutes(date, checkIn, checkOut, schedule) / scheduledMinutes);
}

export type WfhAttendanceCoverage = { workedFraction: number; coversAttendance: boolean };

/** Authorize only time belonging to the approved WFH half, using the same net shift as attendance. */
export function attendanceWfhCoverage(date: string, checkIn: Date | null, checkOut: Date | null,
  schedule: AttendanceWorkSchedule, periods: readonly string[]): WfhAttendanceCoverage {
  const fullDay = periods.includes("FULL_DAY") || (periods.includes("MORNING") && periods.includes("AFTERNOON"));
  if (fullDay) return { workedFraction: checkIn && checkOut ? attendanceWorkFraction(date, checkIn, checkOut, schedule) : 0, coversAttendance: true };
  if (!checkIn || (!periods.includes("MORNING") && !periods.includes("AFTERNOON"))) return { workedFraction: 0, coversAttendance: false };

  // Split at the configured lunch start; attendanceWorkMinutes removes the
  // actual lunch overlap, including when the configured deduction is disabled.
  const boundary = dateTime(date, schedule.lunchBreakStart);
  if (!checkOut) return { workedFraction: 0, coversAttendance: periods.includes(checkIn < boundary ? "MORNING" : "AFTERNOON") };
  const start = periods.includes("MORNING") ? checkIn : new Date(Math.max(checkIn.getTime(), boundary.getTime()));
  const end = periods.includes("MORNING") ? new Date(Math.min(checkOut.getTime(), boundary.getTime())) : checkOut;
  const workedMinutes = attendanceWorkMinutes(date, checkIn, checkOut, schedule);
  const coveredMinutes = start < end ? attendanceWorkMinutes(date, start, end, schedule) : 0;
  const standardMinutes = scheduledWorkMinutes(date, schedule);
  return {
    workedFraction: standardMinutes > 0 ? Math.min(0.5, coveredMinutes / standardMinutes) : 0,
    coversAttendance: workedMinutes > 0 && coveredMinutes >= workedMinutes,
  };
}
