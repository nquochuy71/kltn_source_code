import type { CalItem } from './types';

export const calendarDateKey = (date: Date) => date.toISOString().slice(0, 10);
export const calendarToday = () => calendarDateKey(new Date(Date.now() + 7 * 3600000));
export const calendarDate = (date: string) => new Date(`${date}T00:00:00Z`);
export const isCalendarDay = (date: string | undefined): date is string => Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date);
export const calendarMonth = (date: string) => `${date.slice(0, 7)}-01`;
export const calendarAddDays = (date: string, days: number) => calendarDateKey(new Date(calendarDate(date).getTime() + days * 86400000));
export function calendarAddMonths(month: string, amount: number) {
  const date = calendarDate(month);
  return calendarDateKey(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1)));
}
export function calendarGrid(month: string) {
  const offset = (calendarDate(month).getUTCDay() + 6) % 7;
  const start = calendarAddDays(month, -offset);
  const end = calendarAddDays(calendarAddMonths(month, 1), -1);
  const last = calendarAddDays(end, (7 - calendarDate(end).getUTCDay()) % 7);
  const total = Math.round((calendarDate(last).getTime() - calendarDate(start).getTime()) / 86400000) + 1;
  return Array.from({ length: total }, (_, index) => calendarAddDays(start, index));
}
export function calendarDateLabel(date: string, long = false) {
  return long
    ? calendarDate(date).toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'UTC' })
    : date.split('-').reverse().join('/');
}
export function itemsOnDate(items: CalItem[], date: string) {
  return items.filter(item => item.date <= date && (item.endDate ?? item.date) >= date)
    .sort((a, b) => Number(b.priority === 'HIGH') - Number(a.priority === 'HIGH') ||
      Number(b.category === 'event') - Number(a.category === 'event') || a.title.localeCompare(b.title, 'vi'));
}
