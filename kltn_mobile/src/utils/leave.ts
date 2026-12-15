import { isAxiosError } from 'axios';
import type { ApiResponse, LeaveFilter } from './types';

export const LEAVE_FILTERS: { value: LeaveFilter; label: string }[] = [
  { value: 'ALL', label: 'Tất cả' }, { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'APPROVED', label: 'Đã duyệt' }, { value: 'REJECTED', label: 'Từ chối' },
  { value: 'CANCEL_REQUESTED', label: 'Chờ hủy' }, { value: 'CANCELLED', label: 'Đã hủy' }, { value: 'WITHDRAWN', label: 'Đã rút' },
];
export function leaveData<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) throw new Error(response.error?.message || 'Không thể xử lý đơn nghỉ phép.');
  return response.data;
}
export function leaveError(error: unknown) {
  if (isAxiosError<ApiResponse>(error)) return error.response?.data?.error?.message || 'Không thể kết nối máy chủ. Vui lòng thử lại.';
  return error instanceof Error ? error.message : 'Không thể xử lý đơn nghỉ phép.';
}
export function leaveToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
