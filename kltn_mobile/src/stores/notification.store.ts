import { create } from 'zustand';
import { notificationService } from '@/services/notification.service';
import { notificationData } from '@/utils/notifications';
import { getAuthSessionVersion } from '@/utils/token-storage';

interface NotificationState {
  unreadCount: number | null;
  revision: number;
  setUnreadCount: (count: number) => void;
  reset: () => void;
  refreshUnreadCount: () => Promise<void>;
}

let requestId = 0;
export const useNotificationStore = create<NotificationState>((set, get) => ({
  unreadCount: null, revision: 0,
  setUnreadCount: count => { requestId++; set(state => ({ unreadCount: count, revision: state.revision + 1 })); },
  reset: () => { requestId++; set(state => ({ unreadCount: null, revision: state.revision + 1 })); },
  refreshUnreadCount: async () => {
    const id = ++requestId;
    const version = getAuthSessionVersion();
    const revision = get().revision;
    try {
      const result = notificationData(await notificationService.getNotifications(1, { limit: 1 }));
      if (id === requestId && version === getAuthSessionVersion() && revision === get().revision) {
        set(state => ({ unreadCount: result.unreadCount, revision: state.revision + 1 }));
      }
    } catch {
      // A badge refresh must not turn a connection failure into a zero count.
      // The inbox displays actionable API errors when it is opened.
    }
  },
}));
