import { Platform } from 'react-native';
import { apiClient } from './api-client';
import type { ApiResponse, ChatAttachmentData, ChatAttachmentPage, ChatConversation, ChatConversationDetail, ChatConversationPage, ChatMessage, ChatMessagePage, ChatPickedFile, ChatUnreadState, ChatUser } from '@/utils/types';

const base = '/api/mobile/chat';
const conversationPath = (id: string) => `${base}/conversations/${encodeURIComponent(id)}`;
export const chatService = {
  async getUnread(): Promise<ApiResponse<ChatUnreadState>> {
    return (await apiClient.get(`${base}/unread`)).data;
  },
  async markRead(id: string, lastMessageId: string): Promise<ApiResponse<ChatUnreadState>> {
    return (await apiClient.post(`${conversationPath(id)}/read`, { lastMessageId })).data;
  },
  async searchUsers(q: string): Promise<ApiResponse<ChatUser[]>> {
    return (await apiClient.get(`${base}/users`, { params: { q } })).data;
  },
  async getConversations(page = 1): Promise<ApiResponse<ChatConversationPage>> {
    return (await apiClient.get(`${base}/conversations`, { params: { page, limit: 20 } })).data;
  },
  async openDirect(recipientId: string): Promise<ApiResponse<ChatConversation>> {
    return (await apiClient.post(`${base}/conversations/direct`, { recipientId })).data;
  },
  async getConversation(id: string): Promise<ApiResponse<ChatConversationDetail>> {
    return (await apiClient.get(conversationPath(id))).data;
  },
  async getMessages(id: string, params: { cursor?: string; after?: string } = {}): Promise<ApiResponse<ChatMessagePage>> {
    return (await apiClient.get(`${conversationPath(id)}/messages`, { params: { ...params, limit: 50 } })).data;
  },
  async sendMessage(id: string, content: string, files: ChatPickedFile[] = [], clientMessageId?: string): Promise<ApiResponse<ChatMessage>> {
    if (files.length) {
      const form = new FormData(); form.append('content', content);
      if (clientMessageId) form.append('clientMessageId', clientMessageId);
      for (const file of files) {
        if (Platform.OS === 'web') {
          if (!file.file) throw new Error('Không thể đọc tệp. Vui lòng chọn lại.');
          form.append('files', file.file, file.name);
        } else form.append('files', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' } as unknown as Blob);
      }
      return (await apiClient.post(`${conversationPath(id)}/messages`, form, {
        headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000,
      })).data;
    }
    return (await apiClient.post(`${conversationPath(id)}/messages`, { content, clientMessageId })).data;
  },
  async createMeet(id: string): Promise<ApiResponse<ChatMessage>> {
    return (await apiClient.post(`${conversationPath(id)}/meet`, {}, { timeout: 45000 })).data;
  },
  async getAttachment(id: string): Promise<ApiResponse<ChatAttachmentData>> {
    return (await apiClient.get(`${base}/attachments/${encodeURIComponent(id)}`, { timeout: 60000 })).data;
  },
  async getAttachments(id: string, params: { senderId?: string; cursor?: string } = {}, signal?: AbortSignal): Promise<ApiResponse<ChatAttachmentPage>> {
    return (await apiClient.get(`${conversationPath(id)}/attachments`, { params: { ...params, limit: 30 }, signal })).data;
  },
};
