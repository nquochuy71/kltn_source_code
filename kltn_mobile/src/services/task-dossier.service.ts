import { Platform } from 'react-native';
import { apiClient } from './api-client';
import { encodeBytes } from '@/utils/binary';
import type { ApiResponse, TaskCommentItem, TaskDossier, TaskQcSnapshot } from '@/utils/types';

function payload<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) throw new Error(response.error?.message ?? 'Không thể xử lý công việc.');
  return response.data;
}
const path = (id: string, section: string) => `/api/mobile/tasks/${encodeURIComponent(id)}/${section}`;
export const taskDossierService = {
  async dossier(id: string) {
    return payload((await apiClient.get<ApiResponse<TaskDossier>>(path(id, 'deliverables'))).data);
  },
  async upload(id: string, asset: { uri: string; name: string; mimeType?: string | null; file?: File | null }) {
    const form = new FormData();
    if (Platform.OS === 'web') {
      if (!asset.file) throw new Error('Vui lòng chọn tệp từ thiết bị.');
      form.append('file', asset.file, asset.name);
    } else form.append('file', { uri: asset.uri, name: asset.name, type: asset.mimeType || 'application/octet-stream' } as unknown as Blob);
    return payload((await apiClient.post<ApiResponse<{ id: string }>>(path(id, 'deliverables'), form, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000,
    })).data);
  },
  async document(id: string, action: { action: 'link'; url: string; title: string } | { action: 'handover'; ids: string[]; note?: string; recipient?: string }) {
    return payload((await apiClient.post<ApiResponse<{ id: string }>>(path(id, 'deliverables'), action)).data);
  },
  async remove(id: string, deliverableId: string) {
    return payload((await apiClient.delete<ApiResponse<{ id: string }>>(path(id, 'deliverables'), { params: { deliverableId } })).data);
  },
  async file(id: string, attachmentId: string, name: string) {
    const response = await apiClient.get<ArrayBuffer>(path(id, 'deliverables'), { params: { attachmentId }, responseType: 'arraybuffer', timeout: 60_000 });
    return { name, base64: encodeBytes(new Uint8Array(response.data)), contentType: String(response.headers['content-type'] ?? 'application/octet-stream') };
  },
  async comments(id: string) {
    return payload((await apiClient.get<ApiResponse<TaskCommentItem[]>>(path(id, 'comments'))).data);
  },
  async comment(id: string, body: string) {
    return payload((await apiClient.post<ApiResponse<{ id: string }>>(path(id, 'comments'), { body })).data);
  },
  async snapshot(id: string) {
    return payload((await apiClient.get<ApiResponse<TaskQcSnapshot>>(path(id, 'qc-snapshot'))).data);
  },
  async decide(id: string, action: 'approve' | 'revert', submissionId: string, note?: string) {
    return payload((await apiClient.post<ApiResponse<{ id: string }>>(path(id, 'qc-snapshot'), { action, submissionId, note })).data);
  },
  async submit(id: string, deliverableIds: string[], note?: string) {
    return payload((await apiClient.post<ApiResponse<{ id: string }>>(path(id, 'actions'), { action: 'submit_qc', deliverableIds, note })).data);
  },
  async candidates(id: string) {
    return payload((await apiClient.get<ApiResponse<{ executorId: string | null; users: { id: string; name: string }[] }>>(path(id, 'reassign'))).data);
  },
  async reassign(id: string, executorId: string, expectedExecutorId: string | null) {
    return payload((await apiClient.post<ApiResponse<{ id: string }>>(path(id, 'reassign'), { executorId, expectedExecutorId })).data);
  },
};
