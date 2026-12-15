import { apiClient } from './api-client';
import type { ApiResponse, ChatAttachmentData, LookupAccess, LookupAttachment, LookupContract, LookupContractDetail, LookupCustomer, LookupCustomerDetail, LookupCustomerStatus, PaginatedData } from '@/utils/types';
import { encodeBytes } from '@/utils/binary';
import { isAxiosError } from 'axios';

function dataOf<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) throw new Error(response.error?.message || 'Không thể tải dữ liệu tra cứu.');
  return response.data;
}

const base = '/api/mobile/lookup';
async function downloadContractFile(path: string, fallbackName: string, format?: 'docx' | 'pdf'): Promise<ChatAttachmentData> {
  try {
    const response = await apiClient.get<ArrayBuffer>(path, { params: { format }, responseType: 'arraybuffer', timeout: 60_000 });
    const encodedName = String(response.headers['content-disposition'] ?? '').match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    return { name: encodedName ? decodeURIComponent(encodedName) : fallbackName,
      contentType: String(response.headers['content-type'] ?? 'application/octet-stream'),
      base64: encodeBytes(new Uint8Array(response.data)) };
  } catch (cause) {
    if (isAxiosError(cause) && cause.response?.status === 503 && format === 'pdf') throw new Error('Máy chủ chưa hỗ trợ PDF. Bạn có thể tải bản Word.');
    throw cause;
  }
}
export const lookupService = {
  async access(): Promise<LookupAccess> {
    return dataOf((await apiClient.get<ApiResponse<LookupAccess>>(`${base}/access`)).data);
  },
  async customers(q = '', page = 1, status?: LookupCustomerStatus): Promise<PaginatedData<LookupCustomer>> {
    return dataOf((await apiClient.get<ApiResponse<PaginatedData<LookupCustomer>>>(`${base}/customers`,
      { params: { q, page, limit: 20, status } })).data);
  },
  async attachment(customerId: string, attachment: LookupAttachment) {
    const result = await apiClient.get<ArrayBuffer>(`${base}/customers/${encodeURIComponent(customerId)}/attachments/${encodeURIComponent(attachment.id)}`,
      { responseType: 'arraybuffer', timeout: 60_000 });
    return { name: attachment.originalName, contentType: String(result.headers['content-type'] ?? 'application/octet-stream'),
      base64: encodeBytes(new Uint8Array(result.data)) };
  },
  async customer(id: string): Promise<LookupCustomerDetail> {
    return dataOf((await apiClient.get<ApiResponse<LookupCustomerDetail>>(`${base}/customers/${encodeURIComponent(id)}`)).data);
  },
  async contracts(q = '', page = 1, filters: { status?: string; contractType?: string; docType?: string } = {}): Promise<PaginatedData<LookupContract>> {
    return dataOf((await apiClient.get<ApiResponse<PaginatedData<LookupContract>>>(`${base}/contracts`,
      { params: { q, page, limit: 20, ...filters } })).data);
  },
  async contract(id: string): Promise<LookupContractDetail> {
    return dataOf((await apiClient.get<ApiResponse<LookupContractDetail>>(`${base}/contracts/${encodeURIComponent(id)}`)).data);
  },
  contractExport(id: string, format: 'docx' | 'pdf') {
    return downloadContractFile(`${base}/contracts/${encodeURIComponent(id)}/export`, `Hop_dong.${format}`, format);
  },
  contractAttachment(id: string, attachment: LookupAttachment) {
    return downloadContractFile(`${base}/contracts/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachment.id)}`, attachment.originalName);
  },
};
