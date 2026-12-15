import { apiClient } from './api-client';
import { ApiResponse, ChatAttachmentData, PaginatedData, TaskDetail, TaskItem, WorkAccess, WorkManagerData, WorkNavigation, WorkSection, WorkTaskPage } from '@/utils/types';

export const taskService = {
  async getCreateOptions() {
    return (await apiClient.get<ApiResponse<{
      canCreate: boolean;
      staff: { id: string; name: string }[];
      customers: { id: string; name: string }[];
    }>>('/api/mobile/tasks', { params: { view: 'create-options' } })).data;
  },
  async createAdHocTask(input: {
    title: string; customerId: string | null; dueAt: string | null; note: string;
    isSelfAssigned: boolean; assigneeIds: string[];
    steps: { title: string; isGate: boolean; requiresReview: boolean }[];
  }) {
    return (await apiClient.post<ApiResponse<{ createdCount: number; ids: string[] }>>('/api/mobile/tasks', input)).data;
  },
  async getWorkAccess(): Promise<ApiResponse<WorkAccess>> {
    const res = await apiClient.get<ApiResponse<WorkAccess>>('/api/mobile/workspace', { params: { section: 'access' } });
    return res.data;
  },

  async getWorkNavigation(filters: { period?: string; customerId?: string; q?: string }): Promise<ApiResponse<WorkNavigation>> {
    const res = await apiClient.get<ApiResponse<WorkNavigation>>('/api/mobile/workspace', { params: { section: 'navigation', groupBy: 'job', ...filters } });
    return res.data;
  },

  async getWorkspaceTasks(section: Exclude<WorkSection, 'manager'>, params?: {
    page?: number; limit?: number; period?: string; q?: string; customerId?: string;
  }): Promise<ApiResponse<WorkTaskPage>> {
    const res = await apiClient.get<ApiResponse<WorkTaskPage>>('/api/mobile/workspace', { params: { section, groupBy: 'job', ...params } });
    return res.data;
  },

  async getManagerWorkspace(filters: { period?: string; customerId?: string; q?: string }): Promise<ApiResponse<WorkManagerData>> {
    const res = await apiClient.get<ApiResponse<WorkManagerData>>('/api/mobile/workspace', { params: { section: 'manager', ...filters } });
    return res.data;
  },

  async workAction(taskId: string, action: 'resolve' | 'escalate', note?: string): Promise<ApiResponse<{ taskId: string; action: string }>> {
    const res = await apiClient.post<ApiResponse<{ taskId: string; action: string }>>('/api/mobile/workspace/actions', { taskId, action, note });
    return res.data;
  },

  async getTasks(params?: {
    page?: number;
    limit?: number;
    status?: string;
    period?: string;
  }): Promise<ApiResponse<PaginatedData<TaskItem>>> {
    const res = await apiClient.get<ApiResponse<PaginatedData<TaskItem>>>('/api/mobile/tasks', { params });
    return res.data;
  },

  async getTaskDetail(id: string): Promise<ApiResponse<TaskDetail>> {
    const res = await apiClient.get<ApiResponse<TaskDetail>>(`/api/mobile/tasks/${id}`);
    return res.data;
  },

  async updateStatus(id: string, status: 'IN_PROGRESS' | 'DONE'): Promise<ApiResponse<{ id: string }>> {
    const res = await apiClient.patch<ApiResponse<{ id: string }>>(`/api/mobile/tasks/${id}/status`, { status });
    return res.data;
  },

  async taskAction(id: string, action: 'pause' | 'resume' | 'wait_for_docs' | 'docs_received' | 'submit_qc', note?: string, evidenceUrl?: string): Promise<ApiResponse<{ id: string }>> {
    return (await apiClient.post(`/api/mobile/tasks/${id}/actions`, { action, note, evidenceUrl })).data;
  },

  async downloadTaskEvidence(taskId: string, attachmentId: string) {
    return (await apiClient.post<ApiResponse<ChatAttachmentData>>(`/api/mobile/tasks/${encodeURIComponent(taskId)}/actions`, {
      action: 'download_evidence', attachmentId,
    }, { timeout: 60000 })).data;
  },
  async toggleChecklist(id: string, checklistItemId: string, done: boolean): Promise<ApiResponse<{ id: string; done: boolean }>> {
    const res = await apiClient.post<ApiResponse<{ id: string; done: boolean }>>(`/api/mobile/tasks/${id}/checklist`, {
      checklistItemId,
      done,
    });
    return res.data;
  },

  async reportStuck(id: string, stuckNote: string): Promise<ApiResponse<void>> {
    const res = await apiClient.post<ApiResponse<void>>(`/api/mobile/tasks/${id}/stuck`, {
      stuckNote,
    });
    return res.data;
  },
};
