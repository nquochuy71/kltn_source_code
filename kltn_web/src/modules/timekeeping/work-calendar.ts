export const DEFAULT_WORKING_DAYS = ["T2", "T3", "T4", "T5", "T6", "T7"] as const;

export type WorkCalendarExceptionKind = "HOLIDAY" | "COMPANY_OFF" | "WORKING_DAY";

export type CalendarSettingSnapshot = {
  effectiveDate: Date | string;
  workingDays: string[];
  isActive?: boolean;
};

export type CalendarExceptionSnapshot = {
  date: string;
  endDate?: string | null;
  name: string;
  type: WorkCalendarExceptionKind;
  isPaid?: boolean;
  workCredit?: number | null;
};

export type ResolvedWorkDate = {
  date: string;
  isWorkingDay: boolean;
  weekdayCode: string;
  exception: CalendarExceptionSnapshot | null;
};

/** Calendar credit is independent of attendance and personal leave balances. */
export function calendarWorkCredit(day: ResolvedWorkDate): number {
  if (day.isWorkingDay || !day.exception) return 0;
  const credit = day.exception.workCredit ?? (day.exception.isPaid ? 1 : 0);
  return Number.isFinite(credit) ? Math.min(1, Math.max(0, credit)) : 0;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_CODES = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

export function isIsoDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function toIsoDate(value: Date | string): string {
  if (typeof value === "string" && DATE_PATTERN.test(value)) return value;
  return new Date(value).toISOString().slice(0, 10);
}

export function enumerateIsoDates(startDate: string, endDate: string, maximumDays = 370): string[] {
  if (!isIsoDate(startDate) || !isIsoDate(endDate) || endDate < startDate) return [];
  const dates: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  while (cursor <= end && dates.length < maximumDays) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function getMonthBounds(month: string): { startDate: string; endDate: string } | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, monthNumber] = month.split("-").map(Number);
  const endDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { startDate: `${month}-01`, endDate: `${month}-${String(endDay).padStart(2, "0")}` };
}

function getWeekdayCode(date: string): string {
  return WEEKDAY_CODES[new Date(`${date}T00:00:00.000Z`).getUTCDay()];
}

function findEffectiveSetting(date: string, settings: CalendarSettingSnapshot[]): CalendarSettingSnapshot | null {
  return settings
    .filter((setting) => setting.isActive !== false && toIsoDate(setting.effectiveDate) <= date)
    .sort((left, right) => toIsoDate(right.effectiveDate).localeCompare(toIsoDate(left.effectiveDate)))[0] ?? null;
}

export function resolveWorkDate(
  date: string,
  settings: CalendarSettingSnapshot[],
  exceptions: CalendarExceptionSnapshot[],
): ResolvedWorkDate {
  const weekdayCode = getWeekdayCode(date);
  const exception = exceptions.find((item) => item.date <= date && (item.endDate ?? item.date) >= date) ?? null;
  if (exception) {
    return {
      date,
      weekdayCode,
      exception,
      isWorkingDay: exception.type === "WORKING_DAY",
    };
  }
  const setting = findEffectiveSetting(date, settings);
  const workingDays = setting?.workingDays?.length ? setting.workingDays : [...DEFAULT_WORKING_DAYS];
  return { date, weekdayCode, exception: null, isWorkingDay: workingDays.includes(weekdayCode) };
}

export function getWorkingDates(
  startDate: string,
  endDate: string,
  settings: CalendarSettingSnapshot[],
  exceptions: CalendarExceptionSnapshot[],
): string[] {
  return enumerateIsoDates(startDate, endDate).filter(
    (date) => resolveWorkDate(date, settings, exceptions).isWorkingDay,
  );
}

