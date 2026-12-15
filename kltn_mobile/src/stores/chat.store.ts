import { create } from 'zustand';
import { chatService } from '@/services/chat.service';
import { chatData } from '@/utils/chat';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { ChatUnreadState } from '@/utils/types';

interface ChatState {
  unreadCount: number | null;
  counts: Record<string, number>;
  reset: () => void;
  refresh: () => Promise<void>;
  markRead: (id: string, lastMessageId: string) => Promise<void>;
}
let requestId = 0;
let refreshing = false;
export const useChatStore = create<ChatState>(set => {
  const apply = (data: ChatUnreadState, ticket: number, version: number) => {
    if (ticket !== requestId || version !== getAuthSessionVersion()) return;
    set({ unreadCount: data.unreadCount, counts: Object.fromEntries(data.conversations.map(row => [row.id, row.unreadCount])) });
  };
  return {
    unreadCount: null, counts: {},
    reset: () => { requestId++; refreshing = false; set({ unreadCount: null, counts: {} }); },
    refresh: async () => {
      if (refreshing) return;
      refreshing = true;
      const ticket = ++requestId, version = getAuthSessionVersion();
      try { apply(chatData(await chatService.getUnread()), ticket, version); }
      catch { /* Keep the last known count during network failures. */ }
      finally { if (version === getAuthSessionVersion()) refreshing = false; }
    },
    markRead: async (id, lastMessageId) => {
      const ticket = ++requestId, version = getAuthSessionVersion();
      apply(chatData(await chatService.markRead(id, lastMessageId)), ticket, version);
    },
  };
});
