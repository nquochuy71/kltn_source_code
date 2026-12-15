import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useRootNavigationState, useRouter } from 'expo-router';
import type { NotificationResponse } from 'expo-notifications';
import { useAuthStore } from '@/stores/auth.store';
import { useNotificationStore } from '@/stores/notification.store';
import { useChatStore } from '@/stores/chat.store';
import { notificationService } from '@/services/notification.service';
import { nativeNotifications, registerNativePush, reportNativePushFailure, stopNativePush, supportsPushNotifications } from '@/services/push.service';
import { notificationData, notificationDestination } from '@/utils/notifications';
import { getAuthSessionVersion } from '@/utils/token-storage';

export function usePushNotifications() {
  // Bind notification navigation to this root; SDK 58's global router can lose
  // its queue when Android mounts a new root before disposing the previous one.
  const router = useRouter();
  const userId = useAuthStore(state => state.user?.id);
  const checking = useAuthStore(state => state.isCheckingAuth);
  const navigationKey = useRootNavigationState()?.key;

  useEffect(() => {
    if (checking || !navigationKey || !supportsPushNotifications()) return;
    const version = getAuthSessionVersion();
    if (!userId) { void stopNativePush(version); return; }
    let disposed = false, registering = false, opening = false;
    const subscriptions: { remove: () => void }[] = [];
    const handled = new Set<string>();
    const current = () => !disposed && version === getAuthSessionVersion() && useAuthStore.getState().user?.id === userId;
    const register = async () => {
      if (registering || !current()) return;
      registering = true;
      try { await registerNativePush(version, userId); }
      catch { /* The registration service exposes the failure and retry UI; foreground/token rotation also retries. */ }
      finally { registering = false; }
    };
    const refreshBadges = () => {
      if (!current()) return;
      void useNotificationStore.getState().refreshUnreadCount();
      void useChatStore.getState().refresh();
    };
    const open = async (response: NotificationResponse) => {
      const data = response.notification.request.content.data;
      const key = response.notification.request.identifier;
      if (!current() || opening || handled.has(key)) return;
      const notifications = await nativeNotifications();
      if (!current() || opening || handled.has(key)) return;
      if (data?.recipientId !== userId || typeof data?.notificationId !== 'string') {
        if (current()) notifications.clearLastNotificationResponse();
        return;
      }
      opening = true;
      try {
        // Read the owned server record instead of trusting a route inside a push payload.
        const result = notificationData(await notificationService.markAsRead(data.notificationId));
        if (!current()) return;
        handled.add(key);
        notifications.clearLastNotificationResponse();
        useNotificationStore.getState().setUnreadCount(result.unreadCount);
        const destination = notificationDestination(result.item);
        router.push(destination?.href || '/notifications');
      } catch {
        if (current()) {
          handled.add(key); notifications.clearLastNotificationResponse();
          router.push('/notifications'); // The inbox provides retry/error UI when offline or access has changed.
        }
      } finally { opening = false; }
    };
    void nativeNotifications().then(notifications => {
      if (!current()) return;
      notifications.setNotificationHandler({ handleNotification: async notification => {
        const show = useAuthStore.getState().isAuthenticated &&
          notification.request.content.data?.recipientId === useAuthStore.getState().user?.id;
        return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
      } });
      subscriptions.push(notifications.addNotificationReceivedListener(refreshBadges));
      subscriptions.push(notifications.addNotificationResponseReceivedListener(response => { void open(response); }));
      subscriptions.push(notifications.addPushTokenListener(() => { void register(); }));
      const last = notifications.getLastNotificationResponse();
      if (last) void open(last);
      void register();
    }).catch(() => { if (current()) reportNativePushFailure(version, userId); });
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void register(); refreshBadges();
        void nativeNotifications().then(notifications => { const last = notifications.getLastNotificationResponse(); if (last) void open(last); }).catch(() => {});
      }
    });
    return () => { disposed = true; appState.remove(); subscriptions.forEach(subscription => subscription.remove()); };
  }, [userId, checking, navigationKey, router]);
}
