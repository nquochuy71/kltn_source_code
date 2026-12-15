import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { getMonthBounds, isIsoDate } from "@/modules/timekeeping/work-calendar";

const month = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, "Kỳ phải có dạng YYYY-MM.");
const date = z.string().refine(isIsoDate, "Ngày không hợp lệ.");
const id = z.string().trim().min(1).max(128).optional();

export const dashboardFilterSchema = z.object({
  mode: z.enum(["month", "due", "open"]).default("month"),
  period: month.optional(),
  from: date.optional(),
  to: date.optional(),
  source: z.enum(["sop", "adhoc", "annual", "other"]).optional(),
  adhoc: z.enum(["customer", "internal", "meeting"]).optional(),
  categoryId: id,
  departmentId: id,
  workerId: id,
  customerId: id,
  q: z.string().trim().max(200).optional(),
  perspective: z.enum(["worker", "supervisor"]).default("worker"),
  includeIdle: z.enum(["1"]).optional(),
}).superRefine((value, ctx) => {
  if (value.mode === "due" && (!value.from || !value.to || value.from > value.to)) {
    ctx.addIssue({ code: "custom", path: ["from"], message: "Chọn khoảng ngày hạn hợp lệ." });
  }
});

const businessDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });

export function vietnamDay(value: Date): string {
  return businessDate.format(value);
}

export function calendarDaysUntil(dueAt: Date, now: Date): number {
  return (Date.parse(vietnamDay(dueAt)) - Date.parse(vietnamDay(now))) / 86_400_000;
}

export function dateWindow(from: string, to: string) {
  const end = new Date(to + "T00:00:00+07:00");
  end.setTime(end.getTime() + 86_400_000);
  return { gte: new Date(from + "T00:00:00+07:00"), lt: end };
}

export function monthWindow(period: string) {
  const bounds = getMonthBounds(period)!;
  return dateWindow(bounds.startDate, bounds.endDate);
}

export function previousPeriod(period: string): string | null {
  const start = new Date(period + "-01T00:00:00Z");
  start.setUTCDate(0);
  const previous = start.toISOString().slice(0, 7);
  return month.safeParse(previous).success ? previous : null;
}

export type DashboardFilters = Omit<z.infer<typeof dashboardFilterSchema>, "period"> & { period: string };

export function parseDashboardFilters(input: Record<string, unknown>, now: Date): DashboardFilters {
  const values = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== ""));
  const result = dashboardFilterSchema.safeParse(values);
  if (!result.success) throw new ValidationError(result.error.issues[0]?.message);
  const value = result.data;
  return {
    ...value,
    period: value.period ?? vietnamDay(now).slice(0, 7),
    adhoc: value.source === "adhoc" || value.categoryId === "adhoc" ? value.adhoc : undefined,
  };
}

export function dashboardSearch(filters: DashboardFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params;
}
