"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { attendanceWorkHours } from "./attendance-work-time";
import { requireActor } from "@/lib/actor";
import { hasEffectivePermission } from "@/lib/rbac";
import { z } from "zod";
import { getAttendanceContext, recordAttendance, vietnamDateTime, type AttendanceEventPayload } from "./attendance-service";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError, toUserMessage } from "@/lib/errors";
import { resolveDatabaseWorkDate } from "./calendar-service";

export type { OfficeLocation, SaveSettingPayload } from "./setting-validation";
import { SaveSettingSchema, type OfficeLocation, type SaveSettingPayload } from "./setting-validation";
import type { TimekeepingSetting } from "@prisma/client";

async function requireTimekeepingConfigurator() {
  const actor = await requireActiveTimekeepingActor();
  const canConfigure =
    actor.roles.includes("CEO") ||
    (await hasEffectivePermission(actor.userId, "hr.configure", actor.role));
  if (!canConfigure) {
    throw new ForbiddenError("Bạn không có quyền cấu hình chấm công.");
  }
  return actor;
}

async function requireActiveTimekeepingActor() {
  const actor = await requireActor();
  const user = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { id: true, role: true },
  });
  if (!user) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  return { ...actor, role: user.role };
}

// Calculate distance in meters between 2 coordinates (Haversine formula)
function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

function getOfficeLocation(setting: {
  officeName: string;
  officeAddress: string | null;
  officeLatitude: number | null;
  officeLongitude: number | null;
  officeRadiusMeters: number;
}): OfficeLocation | null {
  if (setting.officeLatitude === null || setting.officeLongitude === null) return null;
  return {
    name: setting.officeName,
    address: setting.officeAddress || undefined,
    lat: setting.officeLatitude,
    lng: setting.officeLongitude,
    radiusMeters: setting.officeRadiusMeters,
  };
}

// Get current date string (YYYY-MM-DD) in Asia/Ho_Chi_Minh
export async function getVietnamCurrentDateStr(): Promise<string> {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(now); // YYYY-MM-DD
}

// Get tomorrow date string (YYYY-MM-DD) in Asia/Ho_Chi_Minh
export async function getTomorrowDateStr(): Promise<string> {
  const date = new Date(`${vietnamDateTime().date}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

// Get current time string (HH:mm) in Asia/Ho_Chi_Minh
export async function getVietnamCurrentTimeStr(): Promise<string> {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return formatter.format(now); // HH:mm
}

// 1. Get active settings & historical versions
async function loadTimekeepingSettings() {
  try {
    const allSettings = await prisma.timekeepingSetting.findMany({
      orderBy: { effectiveDate: "desc" },
    });

    const today = vietnamDateTime().date;
    const activeSetting = allSettings.find(s => s.isActive && s.effectiveDate.toISOString().slice(0, 10) <= today) ?? null;

    return {
      success: true,
      activeSetting,
      history: allSettings,
    };
  } catch (error: unknown) {
    const err = error as Error;
    console.error("getTimekeepingSettings error:", err);
    return {
      success: false,
      error: toUserMessage(error),
      activeSetting: null,
      history: [],
    };
  }
}

export type TimekeepingSettingRecord = {
  setting: TimekeepingSetting | null;
  canEdit: boolean;
  minimumEffectiveDate: string;
};

function canChangeSetting(setting: TimekeepingSetting) {
  return setting.effectiveDate.toISOString().slice(0, 10) > vietnamDateTime().date;
}

export async function getTimekeepingSettings() {
  try {
    await requireTimekeepingConfigurator();
    const result = await loadTimekeepingSettings();
    return { ...result, history: result.history.map(setting => ({
      ...setting, canEdit: canChangeSetting(setting), canToggle: canChangeSetting(setting),
    })) };
  } catch (error) {
    return { success: false, error: toUserMessage(error), activeSetting: null, history: [] };
  }
}

export async function getTimekeepingSettingRecordAction(id?: string) {
  try {
    await requireTimekeepingConfigurator();
    const minimumEffectiveDate = await getTomorrowDateStr();
    if (!id) return { success: true as const, data: { setting: null, canEdit: true, minimumEffectiveDate } satisfies TimekeepingSettingRecord };
    const setting = await prisma.timekeepingSetting.findUnique({ where: { id: z.string().min(1).max(191).parse(id) } });
    if (!setting) throw new NotFoundError("Không tìm thấy phiên bản cấu hình chấm công.");
    return { success: true as const, data: { setting, canEdit: canChangeSetting(setting), minimumEffectiveDate } satisfies TimekeepingSettingRecord };
  } catch (error) {
    return { success: false as const, error: toUserMessage(error) };
  }
}

export async function saveTimekeepingSetting(payload: SaveSettingPayload) {
  try {
    const actor = await requireTimekeepingConfigurator();
    const parsed = SaveSettingSchema.safeParse(payload);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
    const input = parsed.data;
    const result = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"timekeeping-settings"})::bigint)`;
      const existing = input.id ? await tx.timekeepingSetting.findUnique({ where: { id: input.id } }) : null;
      if (input.id && !existing) throw new NotFoundError("Không tìm thấy phiên bản cần sửa.");
      if (existing && !canChangeSetting(existing)) throw new ValidationError("Phiên bản đã có hiệu lực chỉ được xem. Hãy tạo phiên bản mới để thay đổi chính sách.");
      if (existing && input.version !== existing.updatedAt.toISOString()) throw new ConflictError("Phiên bản đã thay đổi. Vui lòng tải lại trước khi sửa tiếp.");
      const tomorrow = await getTomorrowDateStr();
      if (input.effectiveDate < tomorrow) throw new ValidationError(`Ngày hiệu lực phải từ ${tomorrow} trở đi.`);
      const effectiveDate = new Date(`${input.effectiveDate}T00:00:00.000Z`);
      const nextDay = new Date(effectiveDate); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const duplicate = await tx.timekeepingSetting.findFirst({ where: {
        effectiveDate: { gte: effectiveDate, lt: nextDay }, ...(input.id ? { id: { not: input.id } } : {}),
      }, select: { id: true } });
      if (duplicate) throw new ValidationError("Ngày hiệu lực này đã có phiên bản cấu hình. Hãy mở phiên bản đó hoặc chọn ngày khác.");
      const data = {
        effectiveDate, versionNote: input.versionNote || null,
        lateThreshold: input.lateThreshold, standardCheckIn: input.standardCheckIn, standardCheckOut: input.standardCheckOut,
        workingDays: input.workingDays, specialHolidays: input.specialHolidays || null,
        standardDaysCount: input.standardDaysCount, maxWorkHoursPerDay: input.maxWorkHoursPerDay, allowedVarianceHours: input.allowedVarianceHours,
        remoteApprovalType: input.remoteApprovalType, rolesRequireSelfie: input.rolesRequireSelfie,
        officeName: input.officeLocation?.name ?? "", officeAddress: input.officeLocation?.address || null,
        officeLatitude: input.officeLocation?.lat ?? null, officeLongitude: input.officeLocation?.lng ?? null,
        officeRadiusMeters: input.officeLocation?.radiusMeters ?? 200,
        allowRemoteCheckIn: input.allowRemoteCheckIn, requireWfhApproval: input.requireWfhApproval,
        mobileAppGpsEnabled: input.mobileAppGpsEnabled, autoGpsCheckIn: input.autoGpsCheckIn,
        lunchBreakStart: input.lunchBreakStart ?? "00:00", lunchBreakEnd: input.lunchBreakEnd ?? "00:00",
        lunchBreakDuration: input.lunchBreakDuration ?? 0,
        allowEarlyCheckInMinutes: input.allowEarlyCheckInMinutes ?? 0, allowLateCheckOutMinutes: input.allowLateCheckOutMinutes ?? 0,
      };
      const saved = existing
        ? await tx.timekeepingSetting.update({ where: { id: existing.id }, data: { ...data, updatedAt: new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1)) } })
        : await tx.timekeepingSetting.create({ data: { ...data, createdById: actor.userId } });
      await tx.auditLog.create({ data: {
        userId: actor.userId, action: existing ? "timekeeping.settings.update" : "timekeeping.settings.create",
        entityType: "TimekeepingSetting", entityId: saved.id, detail: input.versionNote || `Hiệu lực từ ${input.effectiveDate}`,
      } });
      return saved;
    });
    revalidatePath("/settings/timekeeping");
    revalidatePath(`/settings/timekeeping/${result.id}`);
    return { success: true as const, data: result };
  } catch (error) {
    return { success: false as const, error: toUserMessage(error) };
  }
}

export async function toggleTimekeepingSettingStatus(id: string, isActive: boolean, version?: string) {
  try {
    const actor = await requireTimekeepingConfigurator();
    const input = z.object({ id: z.string().min(1).max(191), isActive: z.boolean(), version: z.string().datetime() }).parse({ id, isActive, version });
    const result = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"timekeeping-settings"})::bigint)`;
      const existing = await tx.timekeepingSetting.findUnique({ where: { id: input.id } });
      if (!existing) throw new NotFoundError("Không tìm thấy phiên bản cấu hình.");
      if (!canChangeSetting(existing)) throw new ValidationError("Không được đổi trạng thái phiên bản đã có hiệu lực vì sẽ làm thay đổi công quá khứ.");
      if (existing.updatedAt.toISOString() !== input.version) throw new ConflictError("Phiên bản đã thay đổi. Vui lòng tải lại danh sách.");
      const saved = await tx.timekeepingSetting.update({ where: { id: input.id }, data: { isActive: input.isActive, updatedAt: new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1)) } });
      await tx.auditLog.create({ data: { userId: actor.userId, action: "timekeeping.settings.toggle", entityType: "TimekeepingSetting",
        entityId: input.id, detail: input.isActive ? "Kích hoạt cấu hình chấm công" : "Vô hiệu hóa cấu hình chấm công" } });
      return saved;
    });
    revalidatePath("/settings/timekeeping");
    revalidatePath(`/settings/timekeeping/${id}`);
    return { success: true as const, data: result };
  } catch (error) {
    return { success: false as const, error: error instanceof z.ZodError ? "Dữ liệu phiên bản không hợp lệ. Vui lòng tải lại." : toUserMessage(error) };
  }
}

// 3. Get today status for employee
export async function getTodayTimekeepingStatus() {
  try {
    const actor = await requireActiveTimekeepingActor();
    return { success: true, ...await getAttendanceContext(actor.userId) };
  } catch (error) {
    return { success: false, error: toUserMessage(error), todayStr: "", log: null, activeSetting: null };
  }
}

export async function checkInAction(payload: AttendanceEventPayload) {
  try {
    const log = await recordAttendance(await requireActiveTimekeepingActor(), "checkin", payload);
    revalidatePath("/");
    return { success: true, log };
  } catch (error) { return { success: false, error: toUserMessage(error) }; }
}

export async function checkOutAction(payload: AttendanceEventPayload) {
  try {
    const log = await recordAttendance(await requireActiveTimekeepingActor(), "checkout", payload);
    revalidatePath("/");
    return { success: true, log };
  } catch (error) { return { success: false, error: toUserMessage(error) }; }
}

// 6. Get user timekeeping logs for month
export async function getUserTimekeepingLogs(monthStr?: string) {
  try {
    const actor = await requireActiveTimekeepingActor();
    const dateStr = await getVietnamCurrentDateStr();
    const currentMonth = monthStr || dateStr.substring(0, 7); // YYYY-MM

    const logs = await prisma.timekeepingLog.findMany({
      where: {
        userId: actor.userId,
        date: {
          startsWith: currentMonth,
        },
      },
      orderBy: { date: "desc" },
    });

    return { success: true, logs };
  } catch (error: unknown) {
    const err = error as Error;
    console.error("getUserTimekeepingLogs error:", err);
    return { success: false, error: err.message, logs: [] };
  }
}

// 7. Update Mobile App GPS Last Seen (Pings from Mobile App)
export async function updateMobileGpsLastSeenAction(payload: {
  lat: number;
  lng: number;
  accuracy?: number;
}) {
  try {
    const actor = await requireActiveTimekeepingActor();
    const dateStr = await getVietnamCurrentDateStr();
    const { activeSetting } = await loadTimekeepingSettings();

    if (!activeSetting?.mobileAppGpsEnabled) return { success: false, atSite: false };
    const calendarDay = await resolveDatabaseWorkDate(dateStr);
    if (!calendarDay.isWorkingDay) {
      return { success: false, atSite: false, error: "Hôm nay không phải ngày làm việc theo lịch doanh nghiệp." };
    }

    const office = getOfficeLocation(activeSetting);
    if (!office) return { success: false, atSite: false };

    const atSite =
      calculateDistanceMeters(payload.lat, payload.lng, office.lat, office.lng) <= office.radiusMeters;

    const now = new Date();
    let log = await prisma.timekeepingLog.findUnique({
      where: { userId_date: { userId: actor.userId, date: dateStr } },
    });

    let autoCheckedIn = false;
    if (!log && atSite && activeSetting.autoGpsCheckIn) {
      const currentTimeStr = await getVietnamCurrentTimeStr();
      const isLate = currentTimeStr > (activeSetting.lateThreshold || "08:30");
      log = await prisma.timekeepingLog.upsert({
        where: { userId_date: { userId: actor.userId, date: dateStr } },
        update: {
          lastSeenAt: now,
          lastSeenAtSite: true,
          lastSeenLat: payload.lat,
          lastSeenLng: payload.lng,
        },
        create: {
          userId: actor.userId,
          date: dateStr,
          checkInTime: now,
          checkInLat: payload.lat,
          checkInLng: payload.lng,
          checkInLocationName: office.name,
          autoCheckIn: true,
          lastSeenAt: now,
          lastSeenAtSite: true,
          lastSeenLat: payload.lat,
          lastSeenLng: payload.lng,
          isLate,
          status: isLate ? "LATE" : "NORMAL",
          note: "[Hệ thống tự động Check-in bằng GPS]",
        },
      });
      autoCheckedIn = true;
      revalidatePath("/");
    }

    if (log && log.checkInTime) {
      await prisma.timekeepingLog.update({
        where: { id: log.id },
        data: {
          lastSeenAt: now,
          lastSeenAtSite: atSite,
          lastSeenLat: payload.lat,
          lastSeenLng: payload.lng,
        },
      });
    }

    return { success: true, atSite, autoCheckedIn };
  } catch (error: unknown) {
    const err = error as Error;
    console.error("updateMobileGpsLastSeenAction error:", err);
    return { success: false, atSite: false };
  }
}

// 8. Automatic Check-out Action (Tự động Check-out tan ca theo dhco reference)
export async function runAutoCheckoutAction() {
  try {
    const dateStr = await getVietnamCurrentDateStr();
    const currentTimeStr = await getVietnamCurrentTimeStr();
    const { activeSetting } = await loadTimekeepingSettings();

    if (!activeSetting?.mobileAppGpsEnabled || !activeSetting.autoGpsCheckIn) {
      return { success: true, count: 0, message: "Tự động chấm công GPS đang tắt" };
    }

    const standardCheckOut = activeSetting.standardCheckOut || "17:00";

    // Only run if current time is at or past standardCheckOut
    if (currentTimeStr < standardCheckOut) {
      return {
        success: true,
        count: 0,
        message: `Chưa tới giờ tan ca (${standardCheckOut})`,
      };
    }

    // Find all today logs that checked in but have not checked out
    const openLogs = await prisma.timekeepingLog.findMany({
      where: {
        date: dateStr,
        checkInTime: { not: null },
        checkOutTime: null,
      },
    });

    if (openLogs.length === 0) {
      return { success: true, count: 0, message: "Không có nhân viên nào quên Check-out" };
    }

    // Convert the configured Vietnam shift time to an absolute UTC timestamp.
    const workEndUtc = new Date(`${dateStr}T${standardCheckOut}:00+07:00`);

    let updatedCount = 0;

    for (const log of openLogs) {
      // Trường hợp A: Nếu có mốc GPS xuất hiện tại công ty muộn hơn giờ tan ca -> Lấy mốc lastSeenAt
      // Trường hợp B: Nếu không có vết GPS rời đi muộn hơn -> Lấy đúng Giờ tan ca chuẩn (workEndUtc)
      let autoOutTime = workEndUtc;
      if (log.lastSeenAtSite && log.lastSeenAt && new Date(log.lastSeenAt) > workEndUtc) {
        autoOutTime = new Date(log.lastSeenAt);
      }

      const workHours = attendanceWorkHours(dateStr, log.checkInTime!, autoOutTime, activeSetting);

      const timeStrDisplay = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(autoOutTime);
      const noteAppend = `[🤖 Hệ thống tự động Check-out tan ca lúc ${timeStrDisplay}]`;

      await prisma.timekeepingLog.update({
        where: { id: log.id },
        data: {
          checkOutTime: autoOutTime,
          autoCheckOut: true,
          workHours,
          note: log.note ? `${log.note}\n${noteAppend}` : noteAppend,
        },
      });

      updatedCount++;
    }

    revalidatePath("/");
    revalidatePath("/settings/timekeeping");
    return {
      success: true,
      count: updatedCount,
      message: `Đã tự động Check-out thành công cho ${updatedCount} nhân viên!`,
    };
  } catch (error: unknown) {
    const err = error as Error;
    console.error("runAutoCheckoutAction error:", err);
    return { success: false, error: err.message || "Lỗi tự động Check-out" };
  }
}
