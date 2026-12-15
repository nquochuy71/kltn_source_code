import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getMobileAuthUser, mobileError, mobileSuccess } from "@/lib/mobile-auth";
import { AppError, ForbiddenError, ValidationError } from "@/lib/errors";
import { AttendanceEventSchema, getAttendanceContext, recordAttendance, type AttendanceActor } from "./attendance-service";
import { isIsoDate } from "./work-calendar";
import { prisma } from "@/lib/db";
import { loadAttendanceLeaves } from "./leave-attendance";
import { requiresAttendanceLocationReview } from "./attendance-adjustment";
import { attendanceWfhCoverage, DEFAULT_ATTENDANCE_WORK_SCHEDULE } from "./attendance-work-time";

const MobileEventSchema = AttendanceEventSchema.extend({
  date: z.string().refine(isIsoDate, "Ngày chấm công không hợp lệ."),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
}).strict();

export async function withMobileAttendance(request: Request, handler: (actor: AttendanceActor) => Promise<Response>) {
  let response: Response;
  try {
    const user = await getMobileAuthUser(request);
    if (!user) response = mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    else {
      if (!user.employeeProfile) throw new ForbiddenError("Tài khoản chưa có hồ sơ nhân sự. Vui lòng liên hệ HR.");
      response = await handler({ userId: user.id, role: user.role });
    }
  } catch (error) {
    if (error instanceof AppError) response = mobileError(error.code, error.userMessage, error.httpStatus);
    else if (error instanceof SyntaxError) response = mobileError("INVALID_INPUT", "Nội dung JSON không hợp lệ.", 400);
    else {
      console.error("Mobile attendance error:", error instanceof Error ? error.name : "UnknownError");
      response = mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý chấm công. Vui lòng thử lại.", 500);
    }
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function getMobileAttendanceToday(actor: AttendanceActor) {
  const { todayStr: date, serverNow, activeSetting: setting, calendarDay, log } = await getAttendanceContext(actor.userId);
  const [leaves, review] = await Promise.all([
    loadAttendanceLeaves(prisma, actor.userId, date),
    prisma.timekeepingAdjustment.findFirst({
      where: { userId: actor.userId, date },
      orderBy: { createdAt: "desc" },
      select: { decision: true },
    }),
  ]);
  const approvedWfhPeriods = calendarDay.isWorkingDay ? [...new Set(leaves
    .filter(leave => (leave.leaveTypeCode || leave.leaveType) === "WFH" && (!leave.workingDates.length || leave.workingDates.includes(date)))
    .map(leave => leave.period))] : [];
  const requiresLocationReview = requiresAttendanceLocationReview({
    isFlaggedLocation: log?.isFlaggedLocation ?? false,
    approvedRequestCode: approvedWfhPeriods.length ? "WFH" : null,
    approvedWfhCoversAttendance: attendanceWfhCoverage(date, log?.checkInTime ?? null, log?.checkOutTime ?? null,
      setting ?? DEFAULT_ATTENDANCE_WORK_SCHEDULE, approvedWfhPeriods).coversAttendance,
    reviewDecision: review?.decision,
  });
  const attendanceEnabled = Boolean(setting);
  const nextAction = !attendanceEnabled || log?.checkOutTime ? null : log?.checkInTime ? "checkout" : calendarDay.isWorkingDay ? "checkin" : null;
  const unavailableReason = !setting ? "Hệ thống chưa có cấu hình chấm công đang áp dụng." :
    log?.checkOutTime ? "Đã hoàn thành chấm công hôm nay." :
    !nextAction ? `Hôm nay là ${calendarDay.exception?.name || "ngày nghỉ theo lịch tuần"}.` : null;
  return {
    date, serverNow, attendanceEnabled, nextAction, unavailableReason,
    checkInTime: log?.checkInTime?.toISOString() ?? null,
    checkOutTime: log?.checkOutTime?.toISOString() ?? null,
    checkInLocationName: log?.checkInLocationName ?? null,
    checkOutLocationName: log?.checkOutLocationName ?? null,
    isLate: log?.isLate ?? false, isEarlyLeave: log?.isEarlyLeave ?? false,
    isFlaggedLocation: log?.isFlaggedLocation ?? false, status: log?.status ?? "NOT_CHECKED_IN",
    approvedWfhPeriods, requiresLocationReview,
    workHours: log?.workHours ?? 0,
    calendarDay: { isWorkingDay: calendarDay.isWorkingDay, label: calendarDay.exception?.name ?? null },
    policy: setting ? {
      standardCheckIn: setting.standardCheckIn, standardCheckOut: setting.standardCheckOut,
      lateThreshold: setting.lateThreshold, maxWorkHoursPerDay: setting.maxWorkHoursPerDay,
      requiresSelfie: setting.rolesRequireSelfie.includes(actor.role), requiresGps: true,
      officeName: setting.officeName,
    } : null,
  };
}

export async function submitMobileAttendance(request: Request, event: "checkin" | "checkout") {
  return withMobileAttendance(request, async actor => {
    if (Number(request.headers.get("content-length")) > 3_100_000) {
      throw new AppError("PAYLOAD_TOO_LARGE", "Ảnh selfie vượt quá dung lượng cho phép.", 413);
    }
    const parsed = MobileEventSchema.safeParse(await request.json());
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
    const { date, ...input } = parsed.data;
    await recordAttendance(actor, event, input, date);
    revalidatePath("/");
    revalidatePath("/hr/bang-cong-cua-toi");
    return mobileSuccess(await getMobileAttendanceToday(actor), event === "checkin" ? "Đã check-in." : "Đã check-out.");
  });
}
