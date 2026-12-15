import type { AttendanceToday } from './types';

export function attendanceWfhLabel(today: AttendanceToday): string | null {
  const periods = today.approvedWfhPeriods ?? [];
  if (!periods.length) return null;
  const fullDay = periods.includes('FULL_DAY') || (periods.includes('MORNING') && periods.includes('AFTERNOON'));
  const period = fullDay ? 'Cả ngày' : periods.includes('MORNING') ? 'Buổi sáng' : 'Buổi chiều';
  return `Làm việc từ xa · ${period} · Đã được duyệt`;
}

export function attendanceWarning(today: AttendanceToday): string | null {
  const locationPending = today.requiresLocationReview ?? today.isFlaggedLocation;
  if (locationPending && today.approvedWfhPeriods?.length) return 'Đơn WFH chỉ áp dụng cho buổi đã được duyệt. Phần chấm công ngoài buổi này cần đối chiếu vị trí trước khi được công nhận.';
  if (locationPending) return 'Vị trí ngoài phạm vi chưa được chấp thuận. Công chấm tại đây chưa được công nhận; xem kết quả đối chiếu trong bảng công.';
  if (today.isEarlyLeave) return 'Bản ghi về sớm. Xem kết quả đối chiếu trong bảng công.';
  return null;
}
