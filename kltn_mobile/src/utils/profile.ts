import { isAxiosError } from 'axios';
import type { ApiResponse } from './types';

export const ROLE_LABELS: Record<string, string> = {
  CEO: 'Ban Giám Đốc', MANAGER: 'Trưởng Bộ Phận', ACCOUNTANT: 'Kế Toán Dịch Vụ',
  SALES: 'Kinh Doanh', HR: 'Nhân Sự', FINANCE: 'Kế Toán Nội Bộ',
};
export const CONTRACT_LABELS: Record<string, string> = {
  THU_VIEC: 'Thử việc', CHINH_THUC: 'Chính thức', CTV: 'Cộng tác viên', HOC_VIEC: 'Học việc',
};
export const EMPLOYMENT_LABELS: Record<string, string> = { FULL_TIME: 'Toàn thời gian', PART_TIME: 'Bán thời gian' };

export function profileErrorMessage(error: unknown, fallback: string): string {
  if (isAxiosError<ApiResponse>(error)) return error.response?.data?.error?.message || fallback;
  return error instanceof Error ? error.message : fallback;
}

export function displayProfileDate(iso: string): string {
  return iso ? iso.split('-').reverse().join('/') : '';
}

export function profileBirthdayIso(value: string): string | null {
  if (!value.trim()) return '';
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${year}-${month}-${day}`) return null;
  return `${year}-${month}-${day}`;
}
