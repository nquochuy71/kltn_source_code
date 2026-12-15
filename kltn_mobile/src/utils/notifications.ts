import { isAxiosError } from 'axios';
import type { Href } from 'expo-router';
import type { ApiResponse, NotificationCategory, NotificationItem } from './types';

export function notificationData<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) throw new Error(response.error?.message || 'Không thể xử lý thông báo.');
  return response.data;
}

export function notificationError(error: unknown): string {
  if (isAxiosError<ApiResponse>(error)) return error.response?.data?.error?.message || 'Không thể kết nối. Vui lòng thử lại.';
  return error instanceof Error ? error.message : 'Không thể xử lý thông báo. Vui lòng thử lại.';
}

export function notificationCategory(type: string): string {
  if (type.startsWith('CHAT')) return 'Tin nhắn';
  if (type === 'TASK_REMINDER') return 'Nhắc hạn';
  if (type.startsWith('TASK')) return 'Công việc';
  if (type.startsWith('LEAVE')) return 'Nghỉ phép';
  if (notificationKind(type) === 'attendance') return 'Chấm công & Ca';
  return 'Hệ thống';
}

export function notificationKind(type: string): Exclude<NotificationCategory, 'all'> | 'system' {
  if (type.startsWith('TASK')) return 'tasks';
  if (type.startsWith('LEAVE')) return 'leave';
  if (/^(ATTENDANCE|TIMEKEEPING|SHIFT)/.test(type)) return 'attendance';
  return 'system';
}

const vietnamDay = (date: Date) => Math.floor((date.getTime() + 7 * 60 * 60_000) / 86_400_000);

export function notificationSections(items: NotificationItem[], now = new Date()) {
  const today = vietnamDay(now);
  return [
    { key: 'today', title: 'HÔM NAY', data: items.filter(item => vietnamDay(new Date(item.createdAt)) === today) },
    { key: 'earlier', title: 'HÔM QUA & TRƯỚC ĐÓ', data: items.filter(item => vietnamDay(new Date(item.createdAt)) !== today) },
  ].filter(section => section.data.length > 0).map(section => ({
    ...section, unreadCount: section.data.filter(item => !item.read).length,
  }));
}

export function notificationCardTime(item: NotificationItem, now = new Date()): string {
  const date = new Date(item.createdAt);
  const dayDifference = vietnamDay(now) - vietnamDay(date);
  const clock = () => date.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit', minute: '2-digit', hour12: false });
  if (dayDifference === 0) return notificationKind(item.type) === 'attendance' ? clock() : notificationRelativeTime(item.createdAt, now);
  if (dayDifference === 1) return `Hôm qua, ${clock()}`;
  return notificationTimestamp(item.createdAt);
}

export function notificationDisplayTitle(title: string): string {
  return title.replace(/^\s*\u23F0\uFE0F?\s*/u, '');
}

export function notificationTimestamp(value: string): string {
  return new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

export function notificationRelativeTime(value: string, now = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return 'Vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} giờ trước`;
  if (minutes < 10_080) return `${Math.floor(minutes / 1440)} ngày trước`;
  return notificationTimestamp(value);
}

export function notificationDestination(item: NotificationItem): { href: Href; label: string } | null {
  const entityId = item.entityId;
  if (entityId && /^[a-zA-Z0-9_-]{1,128}$/.test(entityId)) {
    if (item.entityType === 'CalendarEvent') return { href: { pathname: '/calendar/event-modal', params: { id: entityId } } as Href, label: 'Chi tiết sự kiện' };
    if (item.entityType === 'LeaveRequest') return { href: { pathname: '/leave/[id]', params: { id: entityId } }, label: 'Chi tiết đơn nghỉ phép' };
    if (item.entityType === 'Task') return { href: { pathname: '/tasks/[id]', params: { id: entityId } }, label: 'Chi tiết công việc' };
    if (item.entityType === 'Customer') return { href: { pathname: '/lookup/customers/[id]', params: { id: entityId } }, label: 'Hồ sơ khách hàng' };
    if (item.entityType === 'Contract') return { href: { pathname: '/lookup/contracts/[id]', params: { id: entityId } }, label: 'Chi tiết hợp đồng' };
  }
  const link = item.link;
  if (!link || !link.startsWith('/') || link.startsWith('//') || /[\\\u0000-\u0020]/.test(link)) return null;
  const [path, query = ''] = link.split('?');
  if (path === '/calendar') return { href: '/calendar' as Href, label: 'Mở lịch trình' };
  const lookupMatch = /^\/(customers|contracts)\/([^/]+)\/?$/.exec(path);
  if (lookupMatch) {
    let id: string;
    try { id = decodeURIComponent(lookupMatch[2]); } catch { return null; }
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
    return lookupMatch[1] === 'customers'
      ? { href: { pathname: '/lookup/customers/[id]', params: { id } }, label: 'Hồ sơ khách hàng' }
      : { href: { pathname: '/lookup/contracts/[id]', params: { id } }, label: 'Chi tiết hợp đồng' };
  }
  if (path === '/customers' || path === '/contracts') return {
    href: { pathname: '/lookup', params: { tab: path === '/customers' ? 'customers' : 'contracts' } },
    label: path === '/customers' ? 'Mở khách hàng' : 'Mở hợp đồng',
  };
  const params = new URLSearchParams(query);
  const conversationId = path === '/messages' ? params.get('conversation') : null;
  if (conversationId && /^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)) {
    return { href: { pathname: '/chat/[id]', params: { id: conversationId } }, label: 'Mở hội thoại' };
  }
  let taskId: string | null = null;
  try {
    if (path === '/work') taskId = params.get('taskId');
    else if (/^\/tasks\/[^/]+$/.test(path)) taskId = decodeURIComponent(path.slice('/tasks/'.length));
  } catch { return null; }
  if (taskId && /^[a-zA-Z0-9_-]{1,128}$/.test(taskId)) {
    return { href: { pathname: '/tasks/[id]', params: { id: taskId } }, label: 'Mở công việc' };
  }
  if (path === '/tasks' || (path === '/work' && !taskId)) return { href: '/(tabs)/tasks', label: 'Mở công việc' };
  if (path === '/hr/bang-cong-cua-toi') return { href: '/attendance/history' as unknown as Href, label: 'Mở bảng công' };
  if (path === '/hr/nghi-phep') return { href: '/leave' as Href, label: 'Mở đơn nghỉ phép' };
  if (path === '/nghi-phep/cap-phep' && item.type !== 'LEAVE_ALLOCATION_REVIEW') return { href: '/leave/allocations' as Href, label: 'Mở cấp phép của tôi' };
  if (path === '/hr/nghi-phep/phe-duyet') return { href: '/leave/approvals' as Href, label: 'Mở phê duyệt nghỉ phép' };
  if (path === '/profile') return { href: '/(tabs)/profile', label: 'Mở hồ sơ' };
  return null;
}
