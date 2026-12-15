import { apiClient } from './api-client';
import type { ApiResponse, AttendanceHistory, AttendanceToday, CheckInPayload } from '@/utils/types';

export const attendanceService = {
  async getToday(): Promise<ApiResponse<AttendanceToday>> {
    const res = await apiClient.get<ApiResponse<AttendanceToday>>('/api/mobile/attendance/today');
    return res.data;
  },

  async checkIn(payload: CheckInPayload): Promise<ApiResponse<AttendanceToday>> {
    const res = await apiClient.post<ApiResponse<AttendanceToday>>('/api/mobile/attendance/checkin', payload);
    return res.data;
  },

  async checkOut(payload: CheckInPayload): Promise<ApiResponse<AttendanceToday>> {
    const res = await apiClient.post<ApiResponse<AttendanceToday>>('/api/mobile/attendance/checkout', payload);
    return res.data;
  },

  async getHistory(month?: string): Promise<ApiResponse<AttendanceHistory>> {
    const res = await apiClient.get<ApiResponse<AttendanceHistory>>('/api/mobile/attendance/history', {
      params: { month },
    });
    return res.data;
  },
};
