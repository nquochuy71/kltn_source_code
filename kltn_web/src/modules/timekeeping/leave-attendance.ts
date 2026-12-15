import type { Prisma } from "@prisma/client";
import { vietnamDateTime } from "./attendance-service";

type Shift = { standardCheckIn: string; standardCheckOut: string; lateThreshold: string; lunchBreakStart: string; lunchBreakEnd: string };
type Leave = { leaveType: string; leaveTypeCode: string | null; period: string; workingDates: string[] };
const minutes = (value: string) => { const [h, m] = value.split(":").map(Number); return h * 60 + m; };

export function leaveAttendanceFlags(setting: Shift, leaves: Leave[], date: string, checkIn: Date | null, checkOut: Date | null) {
  const absences = leaves.filter(item => (item.leaveTypeCode || item.leaveType) !== "WFH" && (!item.workingDates.length || item.workingDates.includes(date)));
  const morningOff = absences.some(item => item.period !== "AFTERNOON");
  const afternoonOff = absences.some(item => item.period !== "MORNING");
  const allDayOff = morningOff && afternoonOff;
  const grace = Math.max(0, minutes(setting.lateThreshold) - minutes(setting.standardCheckIn));
  const lateThreshold = morningOff ? minutes(setting.lunchBreakEnd) + grace : minutes(setting.lateThreshold);
  const earlyThreshold = afternoonOff ? minutes(setting.lunchBreakStart) : minutes(setting.standardCheckOut);
  return {
    isLate: !allDayOff && !!checkIn && minutes(vietnamDateTime(checkIn).time) > lateThreshold,
    isEarlyLeave: !allDayOff && !!checkOut && minutes(vietnamDateTime(checkOut).time) < earlyThreshold,
  };
}

export async function loadAttendanceLeaves(tx: Prisma.TransactionClient, userId: string, date: string) {
  return tx.leaveRequest.findMany({ where: { userId, status: { in: ["APPROVED", "CANCEL_REQUESTED"] },
    startDate: { lte: new Date(`${date}T23:59:59.999Z`) }, endDate: { gte: new Date(`${date}T00:00:00.000Z`) } },
    select: { leaveType: true, leaveTypeCode: true, period: true, workingDates: true } });
}

// Also run after a retroactive approval/cancellation so recorded flags match
// the same policy as new check-ins; location evidence remains authoritative.
export async function reconcileLeaveAttendance(tx: Prisma.TransactionClient, userId: string, startDate: Date, endDate: Date) {
  const logs = await tx.timekeepingLog.findMany({ where: { userId, date: { gte: startDate.toISOString().slice(0, 10), lte: endDate.toISOString().slice(0, 10) } } });
  for (const log of logs) {
    const setting = await tx.timekeepingSetting.findFirst({ where: { isActive: true, effectiveDate: { lte: new Date(`${log.date}T23:59:59.999Z`) } }, orderBy: { effectiveDate: "desc" } });
    if (!setting) continue;
    const leaves = await loadAttendanceLeaves(tx, userId, log.date);
    const flags = leaveAttendanceFlags(setting, leaves, log.date, log.checkInTime, log.checkOutTime);
    await tx.timekeepingLog.update({ where: { id: log.id }, data: { ...flags, status: log.isFlaggedLocation ? "FLAGGED" : flags.isLate ? "LATE" : "NORMAL" } });
  }
}
