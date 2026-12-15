import { z } from "zod";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Vui lòng nhập giờ hợp lệ (HH:mm).");
const number = (label: string) => z.number({ error: `Vui lòng nhập ${label}.` });

export const SaveSettingSchema = z.object({
  id: z.string().min(1).optional(),
  version: z.string().datetime().optional(),
  effectiveDate: z.string().date("Vui lòng chọn ngày hiệu lực hợp lệ."),
  versionNote: z.string().trim().max(500).optional(),
  lateThreshold: time,
  standardCheckIn: time,
  standardCheckOut: time,
  workingDays: z.array(z.enum(["T2", "T3", "T4", "T5", "T6", "T7", "CN"])).min(1, "Vui lòng chọn ít nhất một ngày làm việc trong tuần."),
  specialHolidays: z.string().max(5000).optional(),
  standardDaysCount: number("số ngày công chuẩn").int().min(1).max(31),
  maxWorkHoursPerDay: number("trần giờ làm").positive().max(24),
  allowedVarianceHours: number("ngưỡng lệch giờ").min(0).max(24),
  remoteApprovalType: z.string().trim().min(1).max(100),
  rolesRequireSelfie: z.array(z.string().trim().min(1)).max(20),
  officeLocation: z.object({
    name: z.string().trim().min(1, "Vui lòng nhập tên vị trí công ty.").max(150),
    address: z.string().trim().max(500).optional(),
    lat: number("vĩ độ").min(-90).max(90),
    lng: number("kinh độ").min(-180).max(180),
    radiusMeters: number("bán kính chấm công").int().min(20).max(5000),
  }).nullable(),
  allowRemoteCheckIn: z.boolean(),
  requireWfhApproval: z.boolean(),
  mobileAppGpsEnabled: z.boolean(),
  autoGpsCheckIn: z.boolean(),
  lunchBreakStart: time.optional(),
  lunchBreakEnd: time.optional(),
  lunchBreakDuration: number("thời gian nghỉ trưa").min(0).max(24).optional(),
  allowEarlyCheckInMinutes: number("số phút check-in sớm").int().min(0).max(720).optional(),
  allowLateCheckOutMinutes: number("số phút check-out trễ").int().min(0).max(720).optional(),
}).superRefine((input, ctx) => {
  if (input.standardCheckOut <= input.standardCheckIn) {
    ctx.addIssue({ code: "custom", path: ["standardCheckOut"], message: "Giờ ra ca phải sau giờ vào ca." });
  }
  if (input.lateThreshold < input.standardCheckIn || input.lateThreshold > input.standardCheckOut) {
    ctx.addIssue({ code: "custom", path: ["lateThreshold"], message: "Mốc đi muộn phải nằm trong ca làm việc." });
  }
  if ((input.lunchBreakDuration ?? 0) > 0) {
    const start = input.lunchBreakStart, end = input.lunchBreakEnd;
    if (!start || !end || end <= start || start < input.standardCheckIn || end > input.standardCheckOut) {
      ctx.addIssue({ code: "custom", path: ["lunchBreakStart"], message: "Khoảng nghỉ trưa phải nằm trong ca và kết thúc sau giờ bắt đầu." });
    } else {
      const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
      if (Math.abs((minutes(end) - minutes(start)) / 60 - input.lunchBreakDuration!) > 0.011) {
        ctx.addIssue({ code: "custom", path: ["lunchBreakDuration"], message: "Số giờ nghỉ trưa không khớp với khoảng giờ đã chọn." });
      }
    }
  }
});

export type SaveSettingPayload = z.input<typeof SaveSettingSchema>;
export type OfficeLocation = NonNullable<SaveSettingPayload["officeLocation"]>;
