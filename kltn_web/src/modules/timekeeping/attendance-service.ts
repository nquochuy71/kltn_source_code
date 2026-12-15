import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError, ConflictError, ValidationError } from "@/lib/errors";
import { resolveDatabaseWorkDate } from "./calendar-service";
import { leaveAttendanceFlags, loadAttendanceLeaves } from "./leave-attendance";
import { attendanceWorkHours } from "./attendance-work-time";

export const AttendanceEventSchema = z.object({
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  photoUrl: z.string().max(3_000_000, "Ảnh selfie vượt quá dung lượng cho phép.")
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/, "Ảnh selfie không hợp lệ.").optional(),
  locationName: z.string().trim().max(500).optional(),
  note: z.string().trim().max(1000).optional(),
}).strict();

export type AttendanceEventPayload = z.infer<typeof AttendanceEventSchema>;
export type AttendanceActor = { userId: string; role: string };

export function vietnamDateTime(now = new Date()) {
  const options = { timeZone: "Asia/Ho_Chi_Minh" };
  return {
    date: new Intl.DateTimeFormat("en-CA", { ...options, year: "numeric", month: "2-digit", day: "2-digit" }).format(now),
    time: new Intl.DateTimeFormat("en-GB", { ...options, hour: "2-digit", minute: "2-digit", hour12: false }).format(now),
  };
}

export async function getEffectiveAttendanceSetting(date: string) {
  return prisma.timekeepingSetting.findFirst({
    where: { isActive: true, effectiveDate: { lte: new Date(`${date}T23:59:59.999Z`) } },
    orderBy: { effectiveDate: "desc" },
  });
}

export async function getAttendanceContext(userId: string) {
  const now = new Date();
  const { date } = vietnamDateTime(now);
  const [activeSetting, calendarDay, log] = await Promise.all([
    getEffectiveAttendanceSetting(date),
    resolveDatabaseWorkDate(date),
    prisma.timekeepingLog.findUnique({ where: { userId_date: { userId, date } } }),
  ]);
  return { todayStr: date, serverNow: now.toISOString(), activeSetting, calendarDay, log };
}

function locationFor(setting: NonNullable<Awaited<ReturnType<typeof getEffectiveAttendanceSetting>>>, input: AttendanceEventPayload) {
  if (setting.officeLatitude === null || setting.officeLongitude === null || input.lat === undefined || input.lng === undefined) {
    return { outside: false, name: input.locationName || "Vị trí không xác định" };
  }
  const radians = (value: number) => value * Math.PI / 180;
  const a = Math.sin(radians(input.lat - setting.officeLatitude) / 2) ** 2 +
    Math.cos(radians(setting.officeLatitude)) * Math.cos(radians(input.lat)) *
    Math.sin(radians(input.lng - setting.officeLongitude) / 2) ** 2;
  const distance = 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  const outside = distance > setting.officeRadiusMeters;
  return { outside, name: outside ? `Ngoài ${setting.officeName} (${Math.round(distance)}m)` : setting.officeName };
}

// Authentication stays in the adapter. Both Web and Mobile call this same command.
// Explicit event types and a serializable transaction prevent duplicate taps/retries
// from overwriting evidence or turning a check-in into a check-out.
export async function recordAttendance(actor: AttendanceActor, event: "checkin" | "checkout", rawInput: unknown, expectedDate?: string) {
  const parsed = AttendanceEventSchema.safeParse(rawInput);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
  const input = parsed.data;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.userId} FOR NO KEY UPDATE`;
        const now = new Date();
        const { date } = vietnamDateTime(now);
        if (expectedDate && expectedDate !== date) {
          throw new ConflictError("Ngày chấm công đã thay đổi. Vui lòng tải lại và chụp ảnh mới.");
        }
        const setting = await tx.timekeepingSetting.findFirst({
          where: { isActive: true, effectiveDate: { lte: new Date(`${date}T23:59:59.999Z`) } },
          orderBy: { effectiveDate: "desc" },
        });
        if (!setting) throw new AppError("ATTENDANCE_DISABLED", "Hệ thống chưa có cấu hình chấm công đang áp dụng.", 403);
        const key = { userId: actor.userId, date };
        const existing = await tx.timekeepingLog.findUnique({ where: { userId_date: key } });
        if (event === "checkin" && existing?.checkInTime) throw new ConflictError("Bạn đã check-in cho ca hôm nay.");
        if (event === "checkout" && !existing?.checkInTime) throw new ConflictError("Bạn chưa thực hiện check-in cho ca hôm nay.");
        if (event === "checkout" && existing?.checkOutTime) throw new ConflictError("Bạn đã check-out cho ca hôm nay.");
        if (setting.rolesRequireSelfie.includes(actor.role) && !input.photoUrl) {
          throw new ValidationError(`Vui lòng chụp ảnh selfie mới trước khi ${event === "checkin" ? "check-in" : "check-out"}.`);
        }
        const location = locationFor(setting, input);
        const leaves = await loadAttendanceLeaves(tx, actor.userId, date);
        const flags = leaveAttendanceFlags(setting, leaves, date, event === "checkin" ? now : existing?.checkInTime ?? null, event === "checkout" ? now : null);
        let log;
        if (event === "checkin") {
          const calendarDay = await resolveDatabaseWorkDate(date, tx);
          if (!calendarDay.isWorkingDay) {
            throw new ValidationError(`Hôm nay là ${calendarDay.exception?.name || "ngày nghỉ theo lịch tuần"}; hệ thống không ghi nhận chấm công thường.`);
          }
          const isLate = flags.isLate;
          const data = {
            checkInTime: now, checkInPhoto: input.photoUrl || null,
            checkInLat: input.lat ?? null, checkInLng: input.lng ?? null,
            checkInLocationName: location.name, isLate, isFlaggedLocation: location.outside,
            status: location.outside ? "FLAGGED" : isLate ? "LATE" : "NORMAL", note: input.note || null,
          };
          if (existing) {
            const updated = await tx.timekeepingLog.updateMany({ where: { id: existing.id, checkInTime: null }, data });
            if (updated.count !== 1) throw new ConflictError("Bạn đã check-in cho ca hôm nay.");
            log = await tx.timekeepingLog.findUniqueOrThrow({ where: { id: existing.id } });
          } else {
            log = await tx.timekeepingLog.create({ data: { ...key, ...data } });
          }
        } else {
          // Narrow explicitly for TypeScript and never allow a negative duration.
          if (!existing?.checkInTime) throw new ConflictError("Bạn chưa check-in.");
          if (now < existing.checkInTime) throw new ConflictError("Giờ vào chưa hợp lệ. Vui lòng liên hệ HR.");
          const updated = await tx.timekeepingLog.updateMany({
            where: { id: existing.id, checkOutTime: null },
            data: {
              checkOutTime: now, checkOutPhoto: input.photoUrl || null,
              checkOutLat: input.lat ?? null, checkOutLng: input.lng ?? null,
              checkOutLocationName: location.name, isEarlyLeave: flags.isEarlyLeave,
              isFlaggedLocation: existing.isFlaggedLocation || location.outside,
              status: existing.isFlaggedLocation || location.outside ? "FLAGGED" : existing.isLate ? "LATE" : "NORMAL",
              workHours: attendanceWorkHours(date, existing.checkInTime, now, setting),
              note: input.note ? `${existing.note || ""}\n${input.note}`.trim() : existing.note,
            },
          });
          if (updated.count !== 1) throw new ConflictError("Bạn đã check-out cho ca hôm nay.");
          log = await tx.timekeepingLog.findUniqueOrThrow({ where: { id: existing.id } });
        }
        await tx.auditLog.create({ data: {
          userId: actor.userId, action: `attendance.${event}`, entityType: "TimekeepingLog", entityId: log.id,
          detail: JSON.stringify({ date, event, channel: expectedDate ? "mobile" : "web" }),
        } });
        return log;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code) && attempt < 2) continue;
      throw error;
    }
  }
  throw new ConflictError("Có thao tác chấm công đồng thời. Vui lòng tải lại trạng thái.");
}
