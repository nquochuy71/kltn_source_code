import { contractDate, documentEnd } from "@/modules/contract/lifecycle";
export const DEFAULT_CRON_TIMEZONE = "Asia/Ho_Chi_Minh";

export function getCronScheduleKey(key: string, dryRun: boolean) {
  return dryRun ? `${key}:dry-run` : key;
}

export const TASK_REMINDER_DAYS = [7, 3, 1, 0]; // 0 = ngày quá hạn
export const CONTRACT_REMINDER_DAYS = [30, 15, 7, 1, 0, -7];

/**
 * Lấy kỳ tháng hiện tại định dạng YYYY-MM theo timezone Việt Nam.
 */
export function getCurrentMonthPeriod(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_CRON_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  });
  return formatter.format(date);
}

/**
 * Lấy kỳ tháng trước định dạng YYYY-MM theo timezone Việt Nam
 */
export function getPreviousMonthPeriod(date: Date = new Date()): string {
  const vnDateStr = date.toLocaleDateString("en-US", { timeZone: DEFAULT_CRON_TIMEZONE });
  const d = new Date(vnDateStr);
  let year = d.getFullYear();
  let month = d.getMonth(); // 0-indexed, 0 = Jan (vì vậy bớt 1 tháng nghĩa là getMonth())

  if (month === 0) {
    month = 12;
    year -= 1;
  }

  const mm = String(month).padStart(2, "0");
  return `${year}-${mm}`;
}

/**
 * Lấy chuỗi ngày YYYY-MM-DD theo timezone Việt Nam
 */
export function getVnDateString(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_CRON_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

export function contractReminderMilestone(contract: Parameters<typeof documentEnd>[0], at: Date) {
  const end = documentEnd(contract);
  if (!end) return null;
  const endDay = contractDate(end);
  const daysDiff = (Date.parse(endDay) - Date.parse(contractDate(at))) / 86_400_000;
  return CONTRACT_REMINDER_DAYS.includes(daysDiff) ? { daysDiff, endDay } : null;
}
