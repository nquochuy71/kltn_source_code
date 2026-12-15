import { isAxiosError } from 'axios';
import { apiClient } from './api-client';
import type { ApiResponse, ChatAttachmentData, LeadDetail, LeadDraft, LeadList, LeadTaxCheck, LeadTaxLookup } from '@/utils/types';

import { encodeBytes } from '@/utils/binary';

async function data<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  try {
    const result = (await request).data;
    if (!result.success || !result.data) throw new Error(result.error?.message ?? 'Không thể xử lý cơ hội bán hàng.');
    return result.data;
  } catch (error) {
    if (isAxiosError<ApiResponse>(error)) throw new Error(error.response?.data?.error?.message ?? 'Không thể kết nối máy chủ.');
    throw error;
  }
}

export const leadService = {
  async canView() {
    const response = await apiClient.get<ApiResponse<{ canView: boolean }>>('/api/mobile/leads', { params: { access: '1' } });
    return response.data.data?.canView === true;
  },
  list(q: string, status?: string, page = 1) {
    return data(apiClient.get<ApiResponse<LeadList>>('/api/mobile/leads', { params: { q, status, page } }));
  },
  detail(id: string) {
    return data(apiClient.get<ApiResponse<LeadDetail>>(`/api/mobile/leads/${encodeURIComponent(id)}`));
  },
  create(input: LeadDraft) {
    return data(apiClient.post<ApiResponse<{ id: string }>>('/api/mobile/leads', input));
  },
  note(id: string, text: string) {
    return data(apiClient.post<ApiResponse<{ id: string }>>(`/api/mobile/leads/${encodeURIComponent(id)}/notes`, { text }));
  },
  checkTax(value: string) {
    return data(apiClient.get<ApiResponse<LeadTaxCheck>>('/api/mobile/leads/check-tax-code', { params: { value } }));
  },
  lookupTax(taxCode: string) {
    return data(apiClient.get<ApiResponse<LeadTaxLookup>>('/api/mobile/leads/lookup-tax', { params: { taxCode }, timeout: 20_000 }));
  },
  async quote(id: string): Promise<ChatAttachmentData> {
    try {
      const response = await apiClient.get<ArrayBuffer>(`/api/mobile/leads/${encodeURIComponent(id)}/export-quote`, {
        timeout: 60_000, responseType: 'arraybuffer',
      });
      const disposition = String(response.headers['content-disposition'] ?? '');
      return { name: disposition.match(/filename="([^"]+)"/)?.[1] ?? 'Bao_gia.docx',
        contentType: String(response.headers['content-type']), base64: encodeBytes(new Uint8Array(response.data)) };
    } catch (error) {
      if (isAxiosError(error) && error.response?.data instanceof ArrayBuffer) {
        let message: string | undefined;
        try {
          const bytes = new Uint8Array(error.response.data);
          const json = JSON.parse(decodeURIComponent(Array.from(bytes, byte => '%' + byte.toString(16).padStart(2, '0')).join(''))) as ApiResponse;
          message = json.error?.message;
        } catch { /* Preserve the fallback message for malformed responses. */ }
        if (message) throw new Error(message);
      }
      throw new Error('Không thể tải báo giá. Vui lòng thử lại.');
    }
  },
};
