import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuthStore } from '@/stores/auth.store';
import { useChatStore } from '@/stores/chat.store';

// One app-level poll keeps the tab badge current even while another tab is open.
export function useChatBadge() {
  const userId = useAuthStore(state => state.user?.id);
  useEffect(() => {
    useChatStore.getState().reset();
    if (!userId) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => { if (timer) { clearInterval(timer); timer = undefined; } };
    const start = () => {
      stop(); void useChatStore.getState().refresh();
      timer = setInterval(() => { void useChatStore.getState().refresh(); }, 4000);
    };
    if (AppState.currentState === null || AppState.currentState === 'active') start();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') start(); else stop(); });
    return () => { stop(); subscription.remove(); useChatStore.getState().reset(); };
  }, [userId]);
}
