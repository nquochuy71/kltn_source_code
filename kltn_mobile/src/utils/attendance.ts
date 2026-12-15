import { isAxiosError } from 'axios';
import type { ApiResponse, AttendanceDay, AttendanceDayStatus, AttendanceToday } from './types';

export { attendanceWarning, attendanceWfhLabel } from './attendance-display';

export const ATTENDANCE_LABELS: Record<AttendanceDayStatus, string> = {
  ON_TIME: 'Đúng giờ', LATE: 'Đi muộn', NEEDS_REVIEW: 'Cần đối chiếu', REJECTED: 'Không được công nhận',
  WFH_APPROVED: 'WFH đủ chấm công', PAID_LEAVE: 'Phép năm', OTHER_LEAVE: 'Nghỉ khác', DAY_OFF: 'Ngày nghỉ',
  ABSENT: 'Vắng mặt', NOT_CHECKED_IN: 'Chưa check-in', NOT_DUE: 'Chưa đến ngày',
};

export function attendanceTime(value?: string | null): string {
  return value ? new Date(value).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false }) : '--:--';
}

export function attendanceDate(value: string): string {
  return value.split('-').reverse().join('/');
}

export function attendanceTodayLabel(today: AttendanceToday | null): string {
  if (!today) return 'Chưa tải được trạng thái';
  if (!today.attendanceEnabled) return 'Chưa có cấu hình';
  if (today.checkOutTime) return 'Đã check-out';
  if (today.checkInTime) return today.isLate ? 'Đã check-in · Đi muộn' : 'Đã check-in';
  return today.calendarDay.isWorkingDay ? 'Chưa check-in' : today.calendarDay.label || 'Ngày nghỉ';
}

export function attendanceError(error: unknown, fallback: string): string {
  if (isAxiosError<ApiResponse>(error)) return error.response?.data?.error?.message || fallback;
  return error instanceof Error ? error.message : fallback;
}

export function attendanceData<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) throw new Error(response.error?.message || 'Không thể tải chấm công.');
  return response.data;
}

export function shiftAttendanceMonth(month: string, offset: number): string {
  const date = new Date(`${month}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function attendanceCalendarWeeks(month: string, days: AttendanceDay[]): (AttendanceDay | null)[][] {
  if (!days.length) return [];
  const firstWeekday = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const cells: (AttendanceDay | null)[] = Array.from({ length: firstWeekday }, () => null);
  cells.push(...[...days].sort((a, b) => a.date.localeCompare(b.date)));
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7));
}
