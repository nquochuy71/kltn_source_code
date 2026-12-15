import { apiClient } from './api-client';
import type { ApiResponse, EmployeeDirectoryItem, EmployeePublicProfile, PaginatedData } from '@/utils/types';

function dataOf<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) {
    throw new Error(response.error?.message || 'Không thể tải hồ sơ nhân viên.');
  }
  return response.data;
}

export const employeeService = {
  async getDirectory(search = '', page = 1): Promise<PaginatedData<EmployeeDirectoryItem>> {
    const response = await apiClient.get<ApiResponse<PaginatedData<EmployeeDirectoryItem>>>('/api/mobile/employees', {
      params: { q: search, page, limit: 20 },
    });
    return dataOf(response.data);
  },
  async getProfile(id: string): Promise<EmployeePublicProfile> {
    const response = await apiClient.get<ApiResponse<EmployeePublicProfile>>(`/api/mobile/employees/${encodeURIComponent(id)}`);
    return dataOf(response.data);
  },
  async getAvatar(id: string): Promise<string> {
    const response = await apiClient.get<ApiResponse<{ dataUrl: string }>>(`/api/mobile/employees/${encodeURIComponent(id)}/avatar`);
    return dataOf(response.data).dataUrl;
  },
};
