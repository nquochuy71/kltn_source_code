import { apiClient } from './api-client';
import type { AiAnswer, AiConversation, AiConversationSummary, AiProviderName, AiProviders, ApiResponse, ChatAttachmentData } from '@/utils/types';

const base = '/api/mobile/ai';
const conversationPath = (id: string) => `${base}/conversations/${encodeURIComponent(id)}`;
export const aiService = {
  async providers(signal?: AbortSignal): Promise<ApiResponse<AiProviders>> { return (await apiClient.get(`${base}/providers`, { signal })).data; },
  async conversations(signal?: AbortSignal): Promise<ApiResponse<AiConversationSummary[]>> { return (await apiClient.get(`${base}/conversations`, { signal })).data; },
  async create(message: string, signal?: AbortSignal): Promise<ApiResponse<{ id: string; title: string }>> { return (await apiClient.post(`${base}/conversations`, { message }, { signal })).data; },
  async conversation(id: string, signal?: AbortSignal): Promise<ApiResponse<AiConversation>> { return (await apiClient.get(conversationPath(id), { signal, timeout: 60000 })).data; },
  async remove(id: string): Promise<ApiResponse<null>> { return (await apiClient.delete(conversationPath(id))).data; },
  async send(message: string, conversationId: string, provider: AiProviderName | undefined, signal: AbortSignal): Promise<ApiResponse<AiAnswer>> {
    return (await apiClient.post(`${base}/chat`, { message, conversationId, provider }, { signal, timeout: 270000 })).data;
  },
  async file(id: string): Promise<ApiResponse<ChatAttachmentData>> { return (await apiClient.get(`${base}/exports/${encodeURIComponent(id)}`, { timeout: 60000 })).data; },
};
