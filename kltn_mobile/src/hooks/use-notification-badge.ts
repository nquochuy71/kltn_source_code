import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuthStore } from '@/stores/auth.store';
import { useNotificationStore } from '@/stores/notification.store';

export function useNotificationBadge() {
  const userId = useAuthStore(state => state.user?.id);
  const unreadCount = useNotificationStore(state => state.unreadCount);
  useEffect(() => {
    if (!userId) { useNotificationStore.getState().reset(); return; }
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => { if (timer) { clearInterval(timer); timer = undefined; } };
    const start = () => {
      stop();
      void useNotificationStore.getState().refreshUnreadCount();
      timer = setInterval(() => { void useNotificationStore.getState().refreshUnreadCount(); }, 30_000);
    };
    if (AppState.currentState === 'active') start();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') start(); else stop(); });
    return () => { stop(); subscription.remove(); useNotificationStore.getState().reset(); };
  }, [userId]);
  return unreadCount;
}
