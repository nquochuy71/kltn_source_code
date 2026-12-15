import { isAxiosError } from 'axios';
import type { ApiResponse, ChatConversation, ChatConversationAttachment, ChatMessage, ChatPickedFile, ChatUploadLimits } from './types';

export const CHAT_MESSAGE_MAX_LENGTH = 2000;
export function chatData<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) throw new Error(response.error?.message || response.message || 'Không thể tải trò chuyện.');
  return response.data;
}
export function chatError(error: unknown): string {
  if (isAxiosError<ApiResponse>(error)) return error.response?.data.error?.message || 'Không thể kết nối máy chủ. Vui lòng thử lại.';
  return error instanceof Error ? error.message : 'Không thể xử lý trò chuyện. Vui lòng thử lại.';
}
export function chatErrorCode(error: unknown): string | undefined {
  return isAxiosError<ApiResponse>(error) ? error.response?.data.error?.code : undefined;
}
export function chatFileSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Number((size / 1024).toFixed(1))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
export function chatFileName(value: string) {
  // Android providers may return URL-encoded names. Repair older messages on display too.
  let name = value;
  try { name = decodeURIComponent(value); } catch { /* Preserve literal or malformed percent escapes. */ }
  return name.normalize('NFC').replace(/[\\/\0\r\n]/g, '_').trim() || 'attachment';
}
export function chatFileExtension(name: string) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}
export function validateChatFiles(files: ChatPickedFile[], limits: ChatUploadLimits): string | null {
  if (files.length > limits.maxFiles) return `Chỉ được gửi tối đa ${limits.maxFiles} tệp trong một tin nhắn.`;
  let total = 0;
  for (const file of files) {
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!extension || !limits.extensions.includes(extension)) return `Tệp "${file.name}" không thuộc định dạng được hỗ trợ.`;
    if (!file.size || file.size < 0) return `Tệp "${file.name}" không có dữ liệu.`;
    if (file.size > limits.maxFileSizeBytes) return `Mỗi tệp không được vượt quá ${chatFileSize(limits.maxFileSizeBytes)}.`;
    total += file.size;
  }
  return total > limits.maxBatchTotalBytes ? 'Tổng dung lượng tệp vượt quá giới hạn.' : null;
}
export function mergeChatMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(current.map(message => [message.id, message]));
  incoming.forEach(message => byId.set(message.id, message));
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}
export function mergeChatConversations(current: ChatConversation[], incoming: ChatConversation[]) {
  const byId = new Map(current.map(item => [item.id, item]));
  incoming.forEach(item => byId.set(item.id, item));
  return [...byId.values()].sort((a, b) => {
    if (a.lastMessageAt !== null && b.lastMessageAt === null) return -1;
    if (a.lastMessageAt === null && b.lastMessageAt !== null) return 1;
    return (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt) || b.id.localeCompare(a.id);
  });
}
export function chatPreview(message: ChatMessage | null) {
  if (!message) return 'Chưa có tin nhắn';
  if (message.type === 'MEET_INVITE') return 'Lời mời Google Meet';
  return message.content || (message.attachments.length ? `Đã gửi ${message.attachments.length} tệp` : '');
}
export function chatInitials(name: string) { return name.trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toUpperCase(); }
export function chatTime(value: string) { return new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); }
export function chatDate(value: string) { return new Date(value).toLocaleDateString('vi-VN'); }
export function groupChatAttachmentDays(files: ChatConversationAttachment[]) {
  const groups = new Map<string, { title: string; data: ChatConversationAttachment[] }>();
  for (const file of files) {
    const date = new Date(file.createdAt);
    const key = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    let group = groups.get(key);
    if (!group) {
      group = { title: date.toLocaleDateString('vi-VN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }), data: [] };
      groups.set(key, group);
    }
    group.data.push(file);
  }
  return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([key, group]) => ({ key, ...group }));
}
export function chatMeetUrl(message: ChatMessage) {
  if (message.type !== 'MEET_INVITE') return null;
  try { const url = new URL(message.content); return url.protocol === 'https:' && url.hostname === 'meet.google.com' ? url.href : null; }
  catch { return null; }
}
