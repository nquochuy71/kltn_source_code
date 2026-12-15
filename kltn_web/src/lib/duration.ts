export const MIN_DURATION_MINUTES = 1;
export const MAX_DURATION_MINUTES = 99 * 60 + 59;
export const MINUTE_MS = 60_000;

export function hoursToMinutes(hours: number): number {
  return Math.round(hours * 60);
}

export function formatDurationMinutes(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60), minutes = totalMinutes % 60;
  return [hours ? `${hours} giờ` : "", minutes || !hours ? `${minutes} phút` : ""].filter(Boolean).join(" ");
}
