import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { DEFAULT_LEAVE_TYPES, getDefaultLeaveType } from "@/modules/hr/leave-type-defaults";
import { collectAttendanceIssues } from "./attendance-adjustment";
import { resolveDailyAttendance, resolveDailyAttendanceCredit, type DailyAttendanceStatus, type ApprovedDailyRequest } from "./daily-attendance";
import { calendarWorkCredit, enumerateIsoDates, getMonthBounds, getWorkingDates, resolveWorkDate } from "./work-calendar";
import { loadCalendarContext } from "./calendar-service";
import { vietnamDateTime } from "./attendance-service";
import { approvedLeaveWfhCoverage, mergeApprovedLeaveDay } from "./approved-leave-day";
import { attendanceWorkFraction, attendanceWorkHours, DEFAULT_ATTENDANCE_WORK_SCHEDULE } from "./attendance-work-time";

const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Kỳ bảng công không hợp lệ.");

export type MonthlyTimesheetRow = {
  userId: string;
  employeeCode: string;
  employeeName: string;
  departmentName: string;
  scheduledDays: number;
  elapsedScheduledDays: number;
  presentDays: number;
  remoteDays: number;
  paidLeaveDays: number;
  otherLeaveDays: number;
  absentDays: number;
  creditedDays: number;
  calendarCreditDays: number;
  missingDays: number;
  lateCount: number;
  earlyLeaveCount: number;
  totalHours: number;
  days: MonthlyTimesheetDay[];
};

export type MonthlyTimesheetDay = {
  date: string;
  status: DailyAttendanceStatus;
  statusDetail: string | null;
  dayOffKind: "WEEKLY" | "HOLIDAY" | "COMPANY_OFF" | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  isEarlyLeave: boolean;
  totalHours: number;
  creditedDays: number;
};

// Callers authenticate and authorize the scope before invoking this shared builder.
export async function buildMonthlyTimesheet(month: string, scope?: string | readonly string[],
  db: Prisma.TransactionClient = prisma, now?: Date) {
  const parsed = MonthSchema.safeParse(month);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
  const bounds = getMonthBounds(parsed.data);
  if (!bounds) throw new ValidationError("Kỳ bảng công không hợp lệ.");

  const scopedUserId = typeof scope === "string" || scope === undefined ? scope : { in: [...scope] };
  const calendar = await loadCalendarContext(bounds.startDate, bounds.endDate, db);
  const monthDates = enumerateIsoDates(bounds.startDate, bounds.endDate);
  const scheduledDates = getWorkingDates(bounds.startDate, bounds.endDate, calendar.settings, calendar.exceptions);
  const today = vietnamDateTime(now).date;
  const elapsedScheduledDates = scheduledDates.filter((date) => date <= today);

  const [users, logs, leaves, leaveTypeRows, adjustments, workSchedules] = await Promise.all([
    db.user.findMany({
      where: {
        id: scopedUserId,
        active: true,
        deletedAt: null,
        employeeProfile: { isNot: null },
      },
      select: {
        id: true,
        name: true,
        department: { select: { name: true } },
        employeeProfile: { select: { code: true, hireDate: true } },
      },
      orderBy: { name: "asc" },
    }),
    db.timekeepingLog.findMany({
      where: {
        userId: scopedUserId,
        date: { gte: bounds.startDate, lte: bounds.endDate },
      },
      select: {
        userId: true,
        date: true,
        checkInTime: true,
        checkOutTime: true,
        autoCheckIn: true,
        isLate: true,
        isEarlyLeave: true,
        isFlaggedLocation: true,
        note: true,
      },
    }),
    db.leaveRequest.findMany({
      where: {
        userId: scopedUserId,
        status: { in: ["APPROVED", "CANCEL_REQUESTED"] },
        startDate: { lte: new Date(`${bounds.endDate}T23:59:59.999Z`) },
        endDate: { gte: new Date(`${bounds.startDate}T00:00:00.000Z`) },
      },
      select: { userId: true, leaveType: true, leaveTypeCode: true, startDate: true, endDate: true, period: true, policyLabel: true, policyWorkCredit: true, workingDates: true },
    }),
    db.leaveTypeSetting.findMany(),
    db.timekeepingAdjustment.findMany({
      where: {
        userId: scopedUserId,
        date: { gte: bounds.startDate, lte: bounds.endDate },
      },
      select: { userId: true, date: true, decision: true, reason: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
    db.timekeepingSetting.findMany({
      where: { isActive: true, effectiveDate: { lte: new Date(`${bounds.endDate}T23:59:59.999Z`) } },
      select: { effectiveDate: true, standardCheckIn: true, standardCheckOut: true,
        lunchBreakStart: true, lunchBreakEnd: true, lunchBreakDuration: true, maxWorkHoursPerDay: true },
      orderBy: { effectiveDate: "desc" },
    }),
  ]);

  const scheduleForDate = (date: string) => workSchedules.find((setting) => setting.effectiveDate.toISOString().slice(0, 10) <= date)
    ?? DEFAULT_ATTENDANCE_WORK_SCHEDULE;
  const workedFractionFor = (date: string, log?: (typeof logs)[number]) => log?.checkInTime && log.checkOutTime
    ? attendanceWorkFraction(date, log.checkInTime, log.checkOutTime, scheduleForDate(date)) : 0;
  const workedHoursFor = (log: (typeof logs)[number]) => log.checkInTime && log.checkOutTime
    ? attendanceWorkHours(log.date, log.checkInTime, log.checkOutTime, scheduleForDate(log.date)) : 0;
  const roundDays = (value: number) => Math.round(value * 100_000) / 100_000;

  const typeMap = new Map(
    (leaveTypeRows.length ? leaveTypeRows : DEFAULT_LEAVE_TYPES).map((item) => [item.code, item]),
  );
  const logsByUser = new Map<string, typeof logs>();
  for (const log of logs) logsByUser.set(log.userId, [...(logsByUser.get(log.userId) ?? []), log]);
  const latestAdjustments = new Map<string, (typeof adjustments)[number]>();
  for (const adjustment of adjustments) {
    const key = `${adjustment.userId}:${adjustment.date}`;
    if (!latestAdjustments.has(key)) latestAdjustments.set(key, adjustment);
  }
  const leavesByUser = new Map<string, typeof leaves>();
  for (const leave of leaves) leavesByUser.set(leave.userId, [...(leavesByUser.get(leave.userId) ?? []), leave]);

  const rows: MonthlyTimesheetRow[] = users.map((user) => {
    const userLogs = logsByUser.get(user.id) ?? [];
    const effectiveLogs = userLogs.filter((log) => latestAdjustments.get(`${user.id}:${log.date}`)?.decision !== "REJECTED");
    const logsByDate = new Map(userLogs.map((log) => [log.date, log]));
    const approvedRequests = new Map<string, ApprovedDailyRequest & { label: string }>();

    for (const leave of leavesByUser.get(user.id) ?? []) {
      const code = leave.leaveTypeCode || leave.leaveType;
      const policy = typeMap.get(code) ?? getDefaultLeaveType(code);
      const startDate = leave.startDate.toISOString().slice(0, 10) < bounds.startDate ? bounds.startDate : leave.startDate.toISOString().slice(0, 10);
      const endDate = leave.endDate.toISOString().slice(0, 10) > bounds.endDate ? bounds.endDate : leave.endDate.toISOString().slice(0, 10);
      for (const date of enumerateIsoDates(startDate, endDate)) {
        if (leave.workingDates.length && !leave.workingDates.includes(date)) continue;
        approvedRequests.set(date, mergeApprovedLeaveDay(approvedRequests.get(date), { code, label: leave.policyLabel ?? policy.label, workCredit: leave.policyWorkCredit ?? policy.workCredit, period: leave.period }));
      }
    }

    const hireDate = user.employeeProfile?.hireDate?.toISOString().slice(0, 10);
    const inEmploymentPeriod = (date: string) => !hireDate || date >= hireDate || logsByDate.has(date)
      || approvedRequests.has(date) || latestAdjustments.has(`${user.id}:${date}`);
    const employeeScheduledDates = scheduledDates.filter(inEmploymentPeriod);
    const employeeElapsedDates = elapsedScheduledDates.filter(inEmploymentPeriod);
    const creditByDate = new Map<string, ReturnType<typeof resolveDailyAttendanceCredit>>();
    const presentCredits = new Map<string, number>();
    const remoteCredits = new Map<string, number>();
    const paidLeaveCredits = new Map<string, number>();
    const otherLeaveCredits = new Map<string, number>();
    for (const date of monthDates) {
      if (!inEmploymentPeriod(date)) continue;
      const log = logsByDate.get(date);
      const calendarDay = resolveWorkDate(date, calendar.settings, calendar.exceptions);
      const credit = resolveDailyAttendanceCredit({
        isWorkingDay: calendarDay.isWorkingDay,
        calendarWorkCredit: date <= today ? calendarWorkCredit(calendarDay) : 0,
        log: log ? {
          hasCheckIn: Boolean(log.checkInTime),
          hasCheckOut: Boolean(log.checkOutTime),
          workedFraction: workedFractionFor(date, log),
          isFlaggedLocation: log.isFlaggedLocation,
        } : null,
        approvedRequest: approvedRequests.get(date) ?? null,
        wfhCoverage: approvedLeaveWfhCoverage(date, log, scheduleForDate(date), approvedRequests.get(date)),
        reviewDecision: latestAdjustments.get(`${user.id}:${date}`)?.decision ?? null,
      });
      creditByDate.set(date, credit);
      presentCredits.set(date, credit.officeCredit ?? (credit.kind === "OFFICE" ? credit.creditedDays : 0));
      remoteCredits.set(date, credit.remoteCredit ?? (credit.kind === "WFH" ? credit.creditedDays : 0));
      paidLeaveCredits.set(date, credit.paidLeaveCredit ?? (credit.kind === "PAID_LEAVE" ? credit.creditedDays : 0));
      otherLeaveCredits.set(date, credit.otherLeaveDays ?? (credit.kind === "OTHER_LEAVE" ? 1 : 0));
    }

    const absentDays = employeeElapsedDates.reduce((sum, date) => { const credit = creditByDate.get(date); return sum + (credit?.absentFraction ?? (credit?.kind === "NONE" ? 1 : 0)); }, 0);
    const totalHours = Math.round(effectiveLogs.reduce((sum, log) => sum + workedHoursFor(log), 0) * 100) / 100;
    const creditedDays = roundDays([...creditByDate.values()].reduce((sum, credit) => sum + credit.creditedDays, 0));
    const calendarCreditDays = roundDays([...creditByDate.values()].reduce((sum, credit) => sum + (credit.kind === "CALENDAR" ? credit.creditedDays : 0), 0));
    const missingDays = roundDays(employeeElapsedDates.reduce((sum, date) => sum + Math.max(0, 1 - (creditByDate.get(date)?.creditedDays ?? 0)), 0));
    const days: MonthlyTimesheetDay[] = monthDates.map((date) => {
      if (!inEmploymentPeriod(date)) return { date, status: "DAY_OFF", statusDetail: "Chưa vào làm", dayOffKind: null,
        checkInTime: null, checkOutTime: null, isEarlyLeave: false, totalHours: 0, creditedDays: 0 };
      const log = logsByDate.get(date);
      const approvedRequest = approvedRequests.get(date) ?? null;
      const latestAdjustment = latestAdjustments.get(`${user.id}:${date}`) ?? null;
      const calendarDay = resolveWorkDate(date, calendar.settings, calendar.exceptions);
      const issues = collectAttendanceIssues({
        selectedDate: date,
        today,
        isWorkingDay: calendarDay.isWorkingDay,
        hasApprovedRequest: Boolean(approvedRequest),
        approvedRequestCode: approvedRequest?.code,
        approvedWfhCoversAttendance: approvedLeaveWfhCoverage(date, log, scheduleForDate(date), approvedRequest).coversAttendance,
        log: log ? {
          hasCheckIn: Boolean(log.checkInTime),
          hasCheckOut: Boolean(log.checkOutTime),
          isFlaggedLocation: log.isFlaggedLocation,
          isEarlyLeave: log.isEarlyLeave,
        } : null,
      });
      const resolved = resolveDailyAttendance({
        selectedDate: date,
        today,
        isWorkingDay: calendarDay.isWorkingDay,
        isCalendarDayOff: Boolean(calendarDay.exception && !calendarDay.isWorkingDay),
        log: log ? {
          hasCheckIn: Boolean(log.checkInTime),
          hasCheckOut: Boolean(log.checkOutTime),
          isLate: log.isLate,
          isEarlyLeave: log.isEarlyLeave,
          isFlaggedLocation: log.isFlaggedLocation,
          autoCheckIn: log.autoCheckIn,
        } : null,
        approvedRequest,
        reviewDecision: latestAdjustment?.decision ?? null,
        hasUnresolvedIssue: !latestAdjustment && issues.length > 0,
      });
      const statusDetail = resolved.status === "DAY_OFF"
        ? calendarDay.exception?.name ?? "Nghỉ theo lịch tuần"
        : resolved.status === "REJECTED"
          ? latestAdjustment?.reason ?? "Bản ghi không được công nhận"
          : approvedRequest?.portions ? approvedRequest.label
          : approvedRequest?.code === "WFH" && !log?.checkInTime
            ? `${approvedRequest.label} · ${date < today ? "Không có check-in, không ghi nhận công" : "Chờ check-in"}`
            : approvedRequest?.code === "WFH" && !log?.checkOutTime
              ? `${approvedRequest.label} · Chưa có check-out, chưa ghi nhận công`
              : approvedRequest?.label ?? (resolved.status === "NEEDS_REVIEW" ? log?.note ?? "Bản ghi cần quản lý kiểm tra" : null);
      const dailyCredit = creditByDate.get(date)?.creditedDays ?? 0;

      return {
        date,
        status: resolved.status,
        statusDetail,
        dayOffKind: resolved.status === "DAY_OFF"
          ? calendarDay.exception?.type === "HOLIDAY"
            ? "HOLIDAY"
            : calendarDay.exception?.type === "COMPANY_OFF"
              ? "COMPANY_OFF"
              : "WEEKLY"
          : null,
        checkInTime: log?.checkInTime?.toISOString() ?? null,
        checkOutTime: log?.checkOutTime?.toISOString() ?? null,
        isEarlyLeave: log?.isEarlyLeave ?? false,
        totalHours: log ? workedHoursFor(log) : 0,
        creditedDays: roundDays(dailyCredit),
      };
    });

    return {
      userId: user.id,
      employeeCode: user.employeeProfile?.code || `NV-${user.id.slice(-6).toUpperCase()}`,
      employeeName: user.name,
      departmentName: user.department?.name || "Chưa gán",
      scheduledDays: employeeScheduledDates.length,
      elapsedScheduledDays: employeeElapsedDates.length,
      presentDays: roundDays([...presentCredits.values()].reduce((sum, value) => sum + value, 0)),
      remoteDays: roundDays([...remoteCredits.values()].reduce((sum, value) => sum + value, 0)),
      paidLeaveDays: roundDays([...paidLeaveCredits.values()].reduce((sum, value) => sum + value, 0)),
      otherLeaveDays: roundDays([...otherLeaveCredits.values()].reduce((sum, value) => sum + value, 0)),
      absentDays: roundDays(absentDays),
      creditedDays,
      calendarCreditDays,
      missingDays,
      lateCount: effectiveLogs.filter((log) => log.isLate).length,
      earlyLeaveCount: effectiveLogs.filter((log) => log.isEarlyLeave).length,
      totalHours,
      days,
    };
  });

  return {
    success: true as const,
    data: {
      month: parsed.data,
      scheduledDays: scheduledDates.length,
      elapsedScheduledDays: elapsedScheduledDates.length,
      dates: monthDates,
      rows,
    },
  };
}
