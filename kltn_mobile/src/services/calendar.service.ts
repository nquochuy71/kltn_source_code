import { apiClient } from './api-client';
import type { ApiResponse, CalendarEventDetail, CalendarEventInput, CalendarFeed, CalendarScopeOption } from '@/utils/types';

const base = '/api/mobile/calendar';
const eventPath = (id: string) => `${base}/events/${encodeURIComponent(id)}`;

function data<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) throw new Error(response.error?.message ?? 'Không thể xử lý lịch trình.');
  return response.data;
}

export const calendarService = {
  async getFeed(params: { from: string; to: string; scope?: CalendarScopeOption; personalOnly?: boolean }, signal?: AbortSignal) {
    return data((await apiClient.get<ApiResponse<CalendarFeed>>(`${base}/feed`, { params, signal })).data);
  },
  async getEvent(id: string, signal?: AbortSignal) {
    return data((await apiClient.get<ApiResponse<CalendarEventDetail>>(eventPath(id), { signal })).data);
  },
  async createEvent(input: CalendarEventInput) {
    return data((await apiClient.post<ApiResponse<{ id: string }>>(`${base}/events`, input)).data);
  },
  async updateEvent(id: string, revision: string, input: CalendarEventInput) {
    return data((await apiClient.patch<ApiResponse<{ id: string }>>(eventPath(id), { ...input, revision })).data);
  },
  async deleteEvent(id: string, revision: string) {
    return data((await apiClient.delete<ApiResponse<{ id: string }>>(eventPath(id), { params: { revision } })).data);
  },
};
