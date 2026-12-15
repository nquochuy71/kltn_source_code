import type { DashboardFilter } from "./types";

export const ALL_TIME_PERIOD = "all_time";

export function getCurrentBusinessPeriod(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return year && month ? `${year}-${month}` : now.toISOString().slice(0, 7);
}

export function buildPeriodOptions(currentPeriod: string, count = 12) {
  const [year, month] = currentPeriod.split("-").map(Number);
  const options = [{ label: "Từ trước đến nay", value: ALL_TIME_PERIOD }];
  if (!year || !month) return options;

  for (let offset = 0; offset < count; offset += 1) {
    const date = new Date(Date.UTC(year, month - 1 - offset, 1));
    const value = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    options.push({
      label: `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`,
      value,
    });
  }
  return options;
}

export function getDashboardPeriodFilter(filters?: DashboardFilter[] | null): DashboardFilter | undefined {
  return filters?.find((filter) => filter.key === "period" && filter.type === "period");
}
