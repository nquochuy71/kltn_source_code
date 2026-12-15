"use server";
import { approvedLeaveWfhCoverage, mergeApprovedLeaveDay, type ApprovedLeaveDay } from "./approved-leave-day";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { AppError, ForbiddenError, toUserMessage, ValidationError } from "@/lib/errors";
import { getSubordinateUserIds, hasEffectivePermission } from "@/lib/rbac";
import { DEFAULT_LEAVE_TYPES, getDefaultLeaveType } from "@/modules/hr/leave-type-defaults";
import {
  calculateAdjustedAttendance,
  collectAttendanceIssues,
  type AttendanceIssueCode,
  type AttendanceReviewDecision,
} from "./attendance-adjustment";
import {
  resolveDailyAttendance,
  type DailyAttendanceStatus,
  type DailyAttendanceSource,
  type DailyWorkMode,
} from "./daily-attendance";
import { isIsoDate, resolveWorkDate } from "./work-calendar";
import { loadCalendarContext } from "./calendar-service";
import { buildMonthlyTimesheet } from "./monthly-timesheet-service";
import { leaveAttendanceFlags } from "./leave-attendance";
import { attendanceWfhCoverage, DEFAULT_ATTENDANCE_WORK_SCHEDULE } from "./attendance-work-time";

const TimesheetScopeSchema = z.enum(["all", "self"]);
const DateSchema = z.string().refine(isIsoDate, "Ngày xem chấm công không hợp lệ.");
const AdjustmentSchema = z.object({
  userId: z.string().trim().min(1, "Không tìm thấy nhân viên cần xử lý."),
  date: z.string().refine(isIsoDate, "Ngày chấm công không hợp lệ."),
  decision: z.enum(["APPROVED", "REJECTED"]),
  checkIn: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ check-in không hợp lệ.").optional().nullable(),
  checkOut: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ check-out không hợp lệ.").optional().nullable(),
  reason: z.string().trim().min(5, "Lý do xử lý cần ít nhất 5 ký tự.").max(1000, "Lý do xử lý không được vượt quá 1000 ký tự."),
});

export type DecideAttendanceAdjustmentInput = z.infer<typeof AdjustmentSchema>;

export type AttendanceAdjustmentHistoryItem = {
  id: string;
  decision: AttendanceReviewDecision;
  issueCodes: AttendanceIssueCode[];
  previousCheckInTime: string | null;
  previousCheckOutTime: string | null;
  adjustedCheckInTime: string | null;
  adjustedCheckOutTime: string | null;
  reason: string;
  reviewedByName: string;
  createdAt: string;
};

export type { MonthlyTimesheetRow, MonthlyTimesheetDay } from "./monthly-timesheet-service";

export type DailyAttendanceRow = {
  userId: string;
  employeeCode: string;
  employeeName: string;
  departmentId: string;
  departmentName: string;
  status: DailyAttendanceStatus;
  statusDetail: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  source: DailyAttendanceSource;
  workMode: DailyWorkMode;
  checkInPhoto: string | null;
  checkOutPhoto: string | null;
  isEarlyLeave: boolean;
  totalHours: number;
  issues: AttendanceIssueCode[];
  requiresReview: boolean;
  reviewDecision: AttendanceReviewDecision | null;
  reviewReason: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  adjustmentHistory: AttendanceAdjustmentHistoryItem[];
  canManageAdjustment: boolean;
};

function currentVietnamDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function requireTimesheetReader() {
  const actor = await getActor();
  if (!actor) throw new ForbiddenError("Vui lòng đăng nhập để xem bảng công.");
  const activeUser = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { id: true },
  });
  if (!activeUser) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  const isCeo = actor.roles.includes("CEO");
  const [canView, canManageAttendance] = await Promise.all([
    isCeo ? Promise.resolve(true) : hasEffectivePermission(actor.userId, "hr.view", actor.role),
    isCeo ? Promise.resolve(true) : hasEffectivePermission(actor.userId, "hr.attendance", actor.role),
  ]);
  const allowed = canView || canManageAttendance;
  if (!allowed) throw new ForbiddenError("Bạn không có quyền xem bảng công nhân sự.");
  return { actor, canManageAttendance };
}

async function requireAttendanceManager() {
  const { actor, canManageAttendance } = await requireTimesheetReader();
  if (!canManageAttendance) throw new ForbiddenError("Bạn không có quyền xử lý sai lệch chấm công.");
  return actor;
}

async function requireSelfTimesheetReader() {
  const actor = await getActor();
  if (!actor) throw new ForbiddenError("Vui lòng đăng nhập để xem bảng công của bạn.");
  const employee = await prisma.user.findFirst({
    where: {
      id: actor.userId,
      active: true,
      deletedAt: null,
      employeeProfile: { isNot: null },
    },
    select: { id: true },
  });
  if (!employee) throw new ForbiddenError("Tài khoản chưa có hồ sơ nhân sự hoạt động.");
  return employee.id;
}

function errorMessage(error: unknown) {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? "Dữ liệu bảng công không hợp lệ.";
  if (error instanceof AppError) return error.userMessage;
  return toUserMessage(error);
}

export async function getDailyAttendanceAction(date: string) {
  try {
    const { actor, canManageAttendance } = await requireTimesheetReader();
    const parsed = DateSchema.safeParse(date);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
    const selectedDate = parsed.data;
    const dayStart = new Date(`${selectedDate}T00:00:00.000Z`);
    const dayEnd = new Date(`${selectedDate}T23:59:59.999Z`);
    const today = currentVietnamDate();

    const calendarContext = await loadCalendarContext(selectedDate, selectedDate);
    const calendarDay = resolveWorkDate(selectedDate, calendarContext.settings, calendarContext.exceptions);
    const [users, logs, leaves, leaveTypeRows, adjustments, workSchedule] = await Promise.all([
      prisma.user.findMany({
        where: { active: true, deletedAt: null, employeeProfile: { isNot: null } },
        select: {
          id: true,
          name: true,
          departmentId: true,
          department: { select: { name: true } },
          employeeProfile: { select: { code: true, hireDate: true } },
        },
        orderBy: { name: "asc" },
      }),
      prisma.timekeepingLog.findMany({
        where: { date: selectedDate },
        select: {
          userId: true,
          checkInTime: true,
          checkOutTime: true,
          checkInPhoto: true,
          checkOutPhoto: true,
          autoCheckIn: true,
          isLate: true,
          isEarlyLeave: true,
          isFlaggedLocation: true,
          workHours: true,
          note: true,
        },
      }),
      prisma.leaveRequest.findMany({
        where: {
          status: { in: ["APPROVED", "CANCEL_REQUESTED"] },
          startDate: { lte: dayEnd },
          endDate: { gte: dayStart },
        },
        select: { userId: true, leaveType: true, leaveTypeCode: true, period: true, policyLabel: true, policyWorkCredit: true, workingDates: true },
      }),
      prisma.leaveTypeSetting.findMany(),
      prisma.timekeepingAdjustment.findMany({
        where: { date: selectedDate },
        select: {
          id: true,
          userId: true,
          decision: true,
          issueCodes: true,
          previousCheckInTime: true,
          previousCheckOutTime: true,
          adjustedCheckInTime: true,
          adjustedCheckOutTime: true,
          reason: true,
          createdAt: true,
          reviewedBy: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.timekeepingSetting.findFirst({
        where: { isActive: true, effectiveDate: { lte: dayEnd } },
        orderBy: { effectiveDate: "desc" },
      }),
    ]);

    const typeMap = new Map(
      (leaveTypeRows.length ? leaveTypeRows : DEFAULT_LEAVE_TYPES).map((item) => [item.code, item]),
    );
    const manageableUserIds = canManageAttendance && !actor.roles.includes("CEO") && !actor.roles.includes("HR")
      ? new Set(await getSubordinateUserIds(actor.userId))
      : null;
    const logByUser = new Map(logs.map((log) => [log.userId, log]));
    const adjustmentHistoryByUser = new Map<string, AttendanceAdjustmentHistoryItem[]>();
    for (const adjustment of adjustments) {
      const item: AttendanceAdjustmentHistoryItem = {
        id: adjustment.id,
        decision: adjustment.decision,
        issueCodes: adjustment.issueCodes as AttendanceIssueCode[],
        previousCheckInTime: adjustment.previousCheckInTime?.toISOString() ?? null,
        previousCheckOutTime: adjustment.previousCheckOutTime?.toISOString() ?? null,
        adjustedCheckInTime: adjustment.adjustedCheckInTime?.toISOString() ?? null,
        adjustedCheckOutTime: adjustment.adjustedCheckOutTime?.toISOString() ?? null,
        reason: adjustment.reason,
        reviewedByName: adjustment.reviewedBy?.name ?? "Tài khoản đã ngừng hoạt động",
        createdAt: adjustment.createdAt.toISOString(),
      };
      adjustmentHistoryByUser.set(adjustment.userId, [
        ...(adjustmentHistoryByUser.get(adjustment.userId) ?? []),
        item,
      ]);
    }
    const requestsByUser = new Map<string, ApprovedLeaveDay>();
    for (const leave of leaves) {
      const code = leave.leaveTypeCode || leave.leaveType;
      const policy = typeMap.get(code) ?? getDefaultLeaveType(code);
      if (leave.workingDates.length && !leave.workingDates.includes(selectedDate)) continue;
      requestsByUser.set(leave.userId, mergeApprovedLeaveDay(requestsByUser.get(leave.userId), { code, label: leave.policyLabel ?? policy.label, workCredit: leave.policyWorkCredit ?? policy.workCredit, period: leave.period }));
    }

    const rows: DailyAttendanceRow[] = users.filter(({ id, employeeProfile }) => {
      const hireDate = employeeProfile?.hireDate?.toISOString().slice(0, 10);
      return !hireDate || selectedDate >= hireDate || logByUser.has(id) || requestsByUser.has(id) || adjustmentHistoryByUser.has(id);
    }).map((user) => {
      const log = logByUser.get(user.id);
      const approvedRequest = requestsByUser.get(user.id) ?? null;
      const adjustmentHistory = adjustmentHistoryByUser.get(user.id) ?? [];
      const latestAdjustment = adjustmentHistory[0] ?? null;
      const issues = collectAttendanceIssues({
        selectedDate,
        today,
        isWorkingDay: calendarDay.isWorkingDay,
        hasApprovedRequest: Boolean(approvedRequest),
        approvedRequestCode: approvedRequest?.code,
        approvedWfhCoversAttendance: approvedLeaveWfhCoverage(selectedDate, log, workSchedule ?? DEFAULT_ATTENDANCE_WORK_SCHEDULE, approvedRequest).coversAttendance,
        log: log ? {
          hasCheckIn: Boolean(log.checkInTime),
          hasCheckOut: Boolean(log.checkOutTime),
          isFlaggedLocation: log.isFlaggedLocation,
          isEarlyLeave: log.isEarlyLeave,
        } : null,
      });
      const requiresReview = issues.length > 0 && !latestAdjustment;
      const resolved = resolveDailyAttendance({
        selectedDate,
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
        hasUnresolvedIssue: requiresReview,
      });

      const statusDetail = resolved.status === "DAY_OFF"
        ? calendarDay.exception?.name ?? "Nghỉ theo lịch tuần"
        : resolved.status === "REJECTED"
          ? latestAdjustment?.reason ?? "Bản ghi không được công nhận"
          : approvedRequest?.portions ? approvedRequest.label
          : approvedRequest?.code === "WFH" && !log?.checkInTime
            ? `${approvedRequest.label} · ${selectedDate < today ? "Không có check-in, không ghi nhận công" : "Chờ check-in"}`
            : approvedRequest?.code === "WFH" && !log?.checkOutTime
              ? `${approvedRequest.label} · Chưa có check-out, chưa ghi nhận công`
              : approvedRequest?.label ?? (resolved.status === "NEEDS_REVIEW" ? log?.note ?? "Bản ghi cần quản lý kiểm tra" : null);

      return {
        userId: user.id,
        employeeCode: user.employeeProfile?.code || `NV-${user.id.slice(-6).toUpperCase()}`,
        employeeName: user.name,
        departmentId: user.departmentId ?? "",
        departmentName: user.department?.name || "Chưa gán",
        status: resolved.status,
        statusDetail,
        checkInTime: log?.checkInTime?.toISOString() ?? null,
        checkOutTime: log?.checkOutTime?.toISOString() ?? null,
        source: resolved.source,
        workMode: resolved.workMode,
        checkInPhoto: log?.checkInPhoto ?? null,
        checkOutPhoto: log?.checkOutPhoto ?? null,
        isEarlyLeave: log?.isEarlyLeave ?? false,
        totalHours: log?.workHours ?? 0,
        issues,
        requiresReview,
        reviewDecision: latestAdjustment?.decision ?? null,
        reviewReason: latestAdjustment?.reason ?? null,
        reviewedByName: latestAdjustment?.reviewedByName ?? null,
        reviewedAt: latestAdjustment?.createdAt ?? null,
        adjustmentHistory,
        canManageAdjustment: canManageAttendance && (manageableUserIds === null || manageableUserIds.has(user.id)),
      };
    });

    return {
      success: true as const,
      data: {
        date: selectedDate,
        today,
        isWorkingDay: calendarDay.isWorkingDay,
        calendarLabel: calendarDay.exception?.name ?? null,
        canManageAttendance,
        rows,
      },
    };
  } catch (error) {
    return { success: false as const, error: errorMessage(error) };
  }
}

export async function getMonthlyTimesheetAction(month: string, rawScope: "all" | "self" = "all") {
  try {
    const parsedScope = TimesheetScopeSchema.safeParse(rawScope);
    if (!parsedScope.success) throw new ValidationError("Phạm vi xem bảng công không hợp lệ.");
    let scopedUserId: string | undefined;
    if (parsedScope.data === "self") scopedUserId = await requireSelfTimesheetReader();
    else await requireTimesheetReader();
    return await buildMonthlyTimesheet(month, scopedUserId);
  } catch (error) {
    return { success: false as const, error: errorMessage(error) };
  }
}

export async function decideAttendanceAdjustmentAction(rawInput: DecideAttendanceAdjustmentInput) {
  try {
    const actor = await requireAttendanceManager();
    const parsed = AdjustmentSchema.safeParse(rawInput);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
    const input = parsed.data;
    const today = currentVietnamDate();
    if (input.date > today) throw new ValidationError("Không thể xử lý chấm công của ngày tương lai.");
    if (!actor.roles.includes("CEO") && !actor.roles.includes("HR")) {
      const subordinateUserIds = await getSubordinateUserIds(actor.userId);
      if (!subordinateUserIds.includes(input.userId)) {
        throw new ForbiddenError("Bạn chỉ được xử lý chấm công của nhân viên cấp dưới.");
      }
    }

    const [employee, calendarDay, setting, existingLog, approvedRequests] = await Promise.all([
      prisma.user.findFirst({
        where: { id: input.userId, active: true, deletedAt: null, employeeProfile: { isNot: null } },
        select: { id: true, name: true },
      }),
      loadCalendarContext(input.date, input.date).then((context) =>
        resolveWorkDate(input.date, context.settings, context.exceptions),
      ),
      prisma.timekeepingSetting.findFirst({ where: { isActive: true }, orderBy: { effectiveDate: "desc" } }),
      prisma.timekeepingLog.findUnique({ where: { userId_date: { userId: input.userId, date: input.date } } }),
      prisma.leaveRequest.findMany({
        where: {
          userId: input.userId,
          status: { in: ["APPROVED", "CANCEL_REQUESTED"] },
          startDate: { lte: new Date(`${input.date}T23:59:59.999Z`) },
          endDate: { gte: new Date(`${input.date}T00:00:00.000Z`) },
        },
        select: { leaveType: true, leaveTypeCode: true, period: true, workingDates: true },
      }),
    ]);
    if (!employee) throw new ValidationError("Nhân viên không tồn tại hoặc đã ngừng hoạt động.");
    if (!calendarDay.isWorkingDay) throw new ValidationError("Không điều chỉnh công trong ngày nghỉ theo lịch doanh nghiệp.");
    if (!setting) throw new ValidationError("Hệ thống chưa có cấu hình chấm công đang áp dụng.");
    if (input.decision === "REJECTED" && !existingLog?.checkInTime) {
      throw new ValidationError("Không có bản ghi check-in để từ chối; ngày này đang được tính vắng sẵn.");
    }

    const approvedRequestCode = approvedRequests
      .map((request) => request.leaveTypeCode || request.leaveType)
      .find((code) => code === "WFH") ?? approvedRequests[0]?.leaveTypeCode ?? approvedRequests[0]?.leaveType ?? null;
    const issues = collectAttendanceIssues({
      selectedDate: input.date,
      today,
      isWorkingDay: calendarDay.isWorkingDay,
      hasApprovedRequest: approvedRequests.length > 0,
      approvedRequestCode,
      approvedWfhCoversAttendance: attendanceWfhCoverage(input.date, existingLog?.checkInTime ?? null, existingLog?.checkOutTime ?? null,
        setting, approvedRequests.filter(request => (request.leaveTypeCode || request.leaveType) === "WFH"
          && (!request.workingDates.length || request.workingDates.includes(input.date))).map(request => request.period)).coversAttendance,
      log: existingLog ? {
        hasCheckIn: Boolean(existingLog.checkInTime),
        hasCheckOut: Boolean(existingLog.checkOutTime),
        isFlaggedLocation: existingLog.isFlaggedLocation,
        isEarlyLeave: existingLog.isEarlyLeave,
      } : null,
    });

    let adjusted: ReturnType<typeof calculateAdjustedAttendance>["data"] | null = null;
    if (input.decision === "APPROVED") {
      if (!input.checkIn || !input.checkOut) {
        throw new ValidationError("Cần nhập đủ giờ check-in và check-out trước khi chấp nhận điều chỉnh.");
      }
      const calculated = calculateAdjustedAttendance({
        date: input.date,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        lateThreshold: setting.lateThreshold,
        standardCheckOut: setting.standardCheckOut,
        maxWorkHoursPerDay: setting.maxWorkHoursPerDay,
        lunchBreakStart: setting.lunchBreakStart,
        lunchBreakEnd: setting.lunchBreakEnd,
        lunchBreakDuration: setting.lunchBreakDuration,
      });
      if (!calculated.success) throw new ValidationError(calculated.error);
      adjusted = calculated.data;
      Object.assign(adjusted, leaveAttendanceFlags(setting, approvedRequests, input.date, adjusted.checkInTime, adjusted.checkOutTime));
    }

    const result = await prisma.$transaction(async (tx) => {
      const log = input.decision === "APPROVED" && adjusted
        ? await tx.timekeepingLog.upsert({
          where: { userId_date: { userId: input.userId, date: input.date } },
          update: {
            checkInTime: adjusted.checkInTime,
            checkOutTime: adjusted.checkOutTime,
            isLate: adjusted.isLate,
            isEarlyLeave: adjusted.isEarlyLeave,
            workHours: adjusted.workHours,
            status: adjusted.isLate ? "LATE" : "NORMAL",
          },
          create: {
            userId: input.userId,
            date: input.date,
            checkInTime: adjusted.checkInTime,
            checkOutTime: adjusted.checkOutTime,
            checkInLocationName: "Bổ sung thủ công",
            checkOutLocationName: "Bổ sung thủ công",
            isLate: adjusted.isLate,
            isEarlyLeave: adjusted.isEarlyLeave,
            workHours: adjusted.workHours,
            status: adjusted.isLate ? "LATE" : "NORMAL",
            note: "[Quản lý bổ sung bản ghi chấm công]",
          },
        })
        : existingLog!;

      const adjustment = await tx.timekeepingAdjustment.create({
        data: {
          timekeepingLogId: log.id,
          userId: input.userId,
          date: input.date,
          decision: input.decision,
          issueCodes: issues,
          previousCheckInTime: existingLog?.checkInTime ?? null,
          previousCheckOutTime: existingLog?.checkOutTime ?? null,
          adjustedCheckInTime: adjusted?.checkInTime ?? existingLog?.checkInTime ?? null,
          adjustedCheckOutTime: adjusted?.checkOutTime ?? existingLog?.checkOutTime ?? null,
          reason: input.reason,
          reviewedById: actor.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: input.decision === "APPROVED" ? "timekeeping.adjustment.approve" : "timekeeping.adjustment.reject",
          entityType: "TimekeepingLog",
          entityId: log.id,
          detail: JSON.stringify({
            employeeId: input.userId,
            employeeName: employee.name,
            date: input.date,
            issueCodes: issues,
            reason: input.reason,
            previousCheckInTime: existingLog?.checkInTime?.toISOString() ?? null,
            previousCheckOutTime: existingLog?.checkOutTime?.toISOString() ?? null,
            adjustedCheckInTime: adjusted?.checkInTime.toISOString() ?? null,
            adjustedCheckOutTime: adjusted?.checkOutTime?.toISOString() ?? null,
          }),
        },
      });
      return adjustment;
    });

    revalidatePath("/hr/bang-cong");
    return {
      success: true as const,
      data: { id: result.id },
      message: input.decision === "APPROVED"
        ? `Đã chấp nhận và cập nhật chấm công ngày ${input.date} cho ${employee.name}.`
        : `Đã từ chối công nhận chấm công ngày ${input.date} của ${employee.name}.`,
    };
  } catch (error) {
    return { success: false as const, error: errorMessage(error) };
  }
}
