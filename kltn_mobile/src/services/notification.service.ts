import { apiClient } from './api-client';
import type { ApiResponse, NotificationCategory, NotificationFilter, NotificationPage, NotificationReadResult, NotificationsReadAllResult, NotificationPreference } from '@/utils/types';

export const notificationService = {
  async getPreferences(): Promise<ApiResponse<NotificationPreference[]>> {
    const res = await apiClient.get<ApiResponse<NotificationPreference[]>>('/api/mobile/notifications/preferences');
    return res.data;
  },
  async updatePreferences(input: { category: NotificationPreference['category']; webPush?: boolean; mobilePush?: boolean }): Promise<ApiResponse<NotificationPreference[]>> {
    const res = await apiClient.patch<ApiResponse<NotificationPreference[]>>('/api/mobile/notifications/preferences', input);
    return res.data;
  },
  async getNotifications(page = 1, options: { filter?: NotificationFilter; category?: NotificationCategory; cursor?: string; limit?: number } = {}): Promise<ApiResponse<NotificationPage>> {
    const res = await apiClient.get<ApiResponse<NotificationPage>>('/api/mobile/notifications', {
      params: { page, limit: 20, ...options },
    });
    return res.data;
  },

  async markAsRead(id: string): Promise<ApiResponse<NotificationReadResult>> {
    const res = await apiClient.patch<ApiResponse<NotificationReadResult>>(`/api/mobile/notifications/${encodeURIComponent(id)}/read`);
    return res.data;
  },

  async markAllAsRead(): Promise<ApiResponse<NotificationsReadAllResult>> {
    const res = await apiClient.post<ApiResponse<NotificationsReadAllResult>>('/api/mobile/notifications/read-all');
    return res.data;
  },
};

// Web and the mobile REST API share the same deployment origin.
export function notificationWebUrl(link: string): string | null {
  if (!link.startsWith('/') || link.startsWith('//') || /[\\\u0000-\u0020]/.test(link)) return null;
  try {
    const origin = new URL(apiClient.defaults.baseURL || '').origin;
    const url = new URL(link, origin);
    return /^https?:$/.test(url.protocol) && url.origin === origin ? url.toString() : null;
  } catch { return null; }
}
