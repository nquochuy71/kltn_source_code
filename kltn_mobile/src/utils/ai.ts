import { isAxiosError } from 'axios';
import type { Href } from 'expo-router';
import type { ApiResponse } from './types';
import { notificationDestination } from './notifications';

export function aiData<T>(result: ApiResponse<T>): T {
  if (!result.success || result.data === undefined) throw new Error(result.error?.message || 'Không thể tải dữ liệu AI.');
  return result.data;
}
export function aiError(error: unknown) {
  if (isAxiosError<ApiResponse>(error)) return error.response?.data?.error?.message || (error.code === 'ECONNABORTED' ? 'Yêu cầu AI đã quá thời gian chờ. Mở lịch sử để kiểm tra trước khi gửi lại.' : 'Không thể kết nối Trợ lý AI. Vui lòng thử lại.');
  return error instanceof Error ? error.message : 'Không thể xử lý yêu cầu AI.';
}
/** Only routes that have a mobile equivalent; never open a model-supplied external URL. */
export function aiDestination(href: string): Href | null {
  const direct = /^\/(lookup\/(?:customers|contracts)|employees|leave|tasks)\/([a-zA-Z0-9_-]{1,128})$/.exec(href);
  if (direct) return href as Href;
  const employee = /^\/(?:profile|hr\/nhan-vien)\/([a-zA-Z0-9_-]{1,128})$/.exec(href);
  if (employee) return `/employees/${employee[1]}` as Href;
  const leave = /^\/hr\/nghi-phep\/(?:phe-duyet\/)?([a-zA-Z0-9_-]{1,128})$/.exec(href);
  if (leave) return `/leave/${leave[1]}` as Href;
  return notificationDestination({ link: href } as Parameters<typeof notificationDestination>[0])?.href ?? null;
}
