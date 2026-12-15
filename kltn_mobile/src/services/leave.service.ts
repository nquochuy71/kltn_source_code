import { apiClient } from './api-client';
import { Platform } from 'react-native';
import type { ApiResponse, ChatAttachmentData, ChatPickedFile, LeaveAllocationPage, LeaveApprovalList, LeaveCreateInput, LeaveChangeAction, LeaveDraft, LeaveDraftInput, LeaveDraftList, LeaveFilter, LeavePeriod, LeavePreview, LeaveRequestDetail, MyLeaveList } from '@/utils/types';

const base = '/api/mobile/leave';
const draftPath = (id: string) => `${base}/drafts/${encodeURIComponent(id)}`;

export const leaveService = {
  async getRequest(id: string) {
    return (await apiClient.get<ApiResponse<LeaveRequestDetail>>(`${base}/requests/${encodeURIComponent(id)}`)).data;
  },
  async getAllocations(page = 1) {
    return (await apiClient.get<ApiResponse<LeaveAllocationPage>>(`${base}/allocations`, { params: { page } })).data;
  },
  async getMine(status: LeaveFilter = 'ALL', page = 1, limit = 20, search = '', year?: number) {
    return (await apiClient.get<ApiResponse<MyLeaveList>>(`${base}/requests`, { params: { status, page, limit, search, year } })).data;
  },
  async getApprovals(status: LeaveFilter = 'PENDING', page = 1, search = '', departmentId?: string) {
    return (await apiClient.get<ApiResponse<LeaveApprovalList>>(`${base}/approvals`, { params: { status, page, limit: 20, search, departmentId } })).data;
  },
  async create(input: LeaveCreateInput) {
    return (await apiClient.post<ApiResponse<{ id: string }>>('/api/mobile/leave/requests', input)).data;
  },
  async decide(id: string, status: 'APPROVED' | 'REJECTED', rejectReason?: string, expectedUpdatedAt?: string) {
    return (await apiClient.post<ApiResponse<null>>(`/api/mobile/leave/requests/${encodeURIComponent(id)}/decision`, { status, rejectReason, expectedUpdatedAt })).data;
  },
  async change(id: string, action: LeaveChangeAction, reason?: string) {
    return (await apiClient.post<ApiResponse<null>>(`${base}/requests/${encodeURIComponent(id)}/change`, { action, reason })).data;
  },
  async preview(startDate: string, endDate: string, period: LeavePeriod, leaveType?: string) {
    return (await apiClient.get<ApiResponse<LeavePreview>>(`${base}/preview`, { params: { startDate, endDate, period, leaveType } })).data;
  },
  async getDrafts(page = 1, search = '') { return (await apiClient.get<ApiResponse<LeaveDraftList>>(`${base}/drafts`, { params: { page, limit: 20, search } })).data; },
  async getDraft(id: string) { return (await apiClient.get<ApiResponse<LeaveDraft>>(draftPath(id))).data; },
  async saveDraft(id: string, input: LeaveDraftInput) { return (await apiClient.put<ApiResponse<LeaveDraft>>(draftPath(id), input)).data; },
  async deleteDraft(id: string) { return (await apiClient.delete<ApiResponse<null>>(draftPath(id))).data; },
  async upload(id: string, revision: number, file: ChatPickedFile) {
    const form = new FormData(); form.append('revision', String(revision));
    if (Platform.OS === 'web') {
      if (!file.file) throw new Error('Không thể đọc tệp. Vui lòng chọn lại.');
      form.append('file', file.file, file.name);
    } else form.append('file', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' } as unknown as Blob);
    return (await apiClient.post<ApiResponse<LeaveDraft>>(`${draftPath(id)}/attachments`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })).data;
  },
  async removeAttachment(id: string, revision: number) { return (await apiClient.delete<ApiResponse<LeaveDraft>>(`${base}/attachments/${encodeURIComponent(id)}`, { data: { revision } })).data; },
  async download(id: string) { return (await apiClient.get<ApiResponse<ChatAttachmentData>>(`${base}/attachments/${encodeURIComponent(id)}`, { timeout: 60000 })).data; },
};
