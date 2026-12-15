import { z } from "zod";

export const CalendarEventIdSchema = z.string().cuid("Mã sự kiện không hợp lệ.");
export const CalendarScopeSchema = z.enum(["PERSONAL", "DEPARTMENT", "COMPANY"]);
export const CalendarKindSchema = z.enum(["EVENT", "REMINDER", "TODO"]);
export const CalendarFeedScopeSchema = z.enum(["MINE", "DEPARTMENT", "COMPANY"]);

export const CalendarEventInputSchema = z.object({
  id: CalendarEventIdSchema.optional(),
  title: z.string().trim().min(1, "Tiêu đề sự kiện là bắt buộc.").max(200),
  note: z.string().trim().max(5000).optional().nullable(),
  startDate: z.string().date("Ngày bắt đầu không hợp lệ."),
  endDate: z.string().date("Ngày kết thúc không hợp lệ.").optional().nullable(),
  kind: CalendarKindSchema.default("EVENT"),
  location: z.string().trim().max(500).optional().nullable(),
  scope: CalendarScopeSchema.default("PERSONAL"),
  departmentId: z.string().cuid().optional().nullable(),
  remindDaysBefore: z.number().int().min(-1).max(365).default(1),
}).superRefine((value, ctx) => {
  if (value.scope === "DEPARTMENT" && !value.departmentId) {
    ctx.addIssue({ code: "custom", path: ["departmentId"], message: "Vui lòng chọn phòng ban." });
  }
  if (value.endDate && value.endDate < value.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu." });
  }
});

export const CalendarFeedInputSchema = z.object({
  from: z.string().date(),
  to: z.string().date(),
  scope: CalendarFeedScopeSchema.optional(),
  personalOnly: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if (value.from > value.to) {
    ctx.addIssue({ code: "custom", path: ["to"], message: "Khoảng thời gian không hợp lệ." });
  }
  const days = (Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / 86_400_000;
  if (days > 400) {
    ctx.addIssue({ code: "custom", path: ["to"], message: "Chỉ được tải tối đa 400 ngày mỗi lần." });
  }
});

export type CalendarEventInput = z.infer<typeof CalendarEventInputSchema>;
export type CalendarFeedInput = z.infer<typeof CalendarFeedInputSchema>;
