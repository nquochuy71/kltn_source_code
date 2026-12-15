import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { notificationService } from '@/services/notification.service';
import { leaveService } from '@/services/leave.service';
import { useNotificationStore } from '@/stores/notification.store';
import { notificationData, notificationError } from '@/utils/notifications';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { NotificationCategory, NotificationFilter, NotificationItem, NotificationPage } from '@/utils/types';

type InboxState = {
  items: NotificationItem[];
  pagination: NotificationPage['pagination'] | null;
  loading: boolean; refreshing: boolean; loadingMore: boolean;
  error: string; moreError: string; actionError: string; busyId: string | null;
  notice: string;
};
const emptyState: InboxState = { items: [], pagination: null, loading: true, refreshing: false, loadingMore: false,
  error: '', moreError: '', actionError: '', busyId: null, notice: '' };

export function useNotifications(filter: NotificationFilter, category: NotificationCategory = 'all') {
  const [state, setState] = useState<InboxState>(emptyState);
  const focused = useRef(false);
  const focusEpoch = useRef(0);
  const requestId = useRef(0);
  const loading = useRef(false);
  const mutating = useRef(false);
  const pagination = useRef<NotificationPage['pagination'] | null>(null);
  const refreshCurrentFilter = useRef<((preserveError?: boolean) => Promise<void>) | null>(null);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'more' = 'refresh', preserveError = false) => {
    if (mode === 'more' && (loading.current || mutating.current || !pagination.current?.hasMore)) return;
    if (mode === 'refresh' && mutating.current) return;
    const id = ++requestId.current;
    const epoch = focusEpoch.current;
    const version = getAuthSessionVersion();
    const countRevision = useNotificationStore.getState().revision;
    const page = mode === 'more' ? (pagination.current?.page ?? 1) + 1 : 1;
    const cursor = mode === 'more' ? pagination.current?.nextCursor ?? undefined : undefined;
    loading.current = true;
    if (mode === 'initial') {
      pagination.current = null;
      setState(previous => ({ ...emptyState, busyId: mutating.current ? previous.busyId : null }));
    } else setState(previous => ({ ...previous, refreshing: mode === 'refresh', loadingMore: mode === 'more',
      error: '', moreError: '', actionError: preserveError ? previous.actionError : '' }));
    try {
      const data = notificationData(await notificationService.getNotifications(page, { filter, category, cursor }));
      if (!focused.current || epoch !== focusEpoch.current || id !== requestId.current || version !== getAuthSessionVersion()) return;
      pagination.current = data.pagination;
      setState(previous => {
        const existingIds = new Set(previous.items.map(item => item.id));
        return { ...previous, items: mode === 'more' ? [...previous.items, ...data.items.filter(item => !existingIds.has(item.id))] : data.items,
          pagination: data.pagination };
      });
      if (countRevision === useNotificationStore.getState().revision) useNotificationStore.getState().setUnreadCount(data.unreadCount);
    } catch (cause) {
      if (focused.current && epoch === focusEpoch.current && id === requestId.current && version === getAuthSessionVersion()) {
        setState(previous => ({ ...previous, ...(mode === 'more' ? { moreError: notificationError(cause) } : { error: notificationError(cause) }) }));
      }
    } finally {
      if (id === requestId.current && epoch === focusEpoch.current) {
        loading.current = false;
        if (focused.current) setState(previous => ({ ...previous, loading: false, refreshing: false, loadingMore: false }));
      }
    }
  }, [filter, category]);

  useEffect(() => { refreshCurrentFilter.current = preserveError => load('refresh', preserveError); }, [load]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    focusEpoch.current++;
    void load('initial');
    return () => { focused.current = false; focusEpoch.current++; requestId.current++; loading.current = false; };
  }, [load]));

  const markRead = async (item: NotificationItem): Promise<NotificationItem | null> => {
    if (loading.current || mutating.current || !focused.current) return null;
    if (item.read) return item;
    mutating.current = true;
    const epoch = focusEpoch.current;
    const version = getAuthSessionVersion();
    const refill = filter === 'unread' && !state.items.some(row => row.id !== item.id);
    let failed = false;
    setState(previous => ({ ...previous, busyId: item.id, actionError: '' }));
    try {
      const result = notificationData(await notificationService.markAsRead(item.id));
      if (!focused.current || epoch !== focusEpoch.current || version !== getAuthSessionVersion()) return null;
      useNotificationStore.getState().setUnreadCount(result.unreadCount);
      setState(previous => ({ ...previous, items: filter === 'unread' ? previous.items.filter(row => row.id !== item.id) :
        previous.items.map(row => row.id === item.id ? result.item : row) }));
      return result.item;
    } catch (cause) {
      failed = true;
      if (focused.current && epoch === focusEpoch.current && version === getAuthSessionVersion()) {
        setState(previous => ({ ...previous, actionError: notificationError(cause) }));
        void useNotificationStore.getState().refreshUnreadCount();
      }
      return null;
    } finally {
      mutating.current = false;
      if (focused.current && version === getAuthSessionVersion()) {
        setState(previous => ({ ...previous, busyId: null }));
        if (epoch !== focusEpoch.current) void refreshCurrentFilter.current?.();
        else if (failed) void load('refresh', true);
        else if (refill && pagination.current?.hasMore) void load('more');
      }
    }
  };

  const markAllRead = async () => {
    if (loading.current || mutating.current || !focused.current) return;
    mutating.current = true;
    const epoch = focusEpoch.current;
    const version = getAuthSessionVersion();
    let failed = false;
    setState(previous => ({ ...previous, busyId: 'all', actionError: '' }));
    try {
      const result = notificationData(await notificationService.markAllAsRead());
      if (!focused.current || epoch !== focusEpoch.current || version !== getAuthSessionVersion()) return;
      useNotificationStore.getState().setUnreadCount(result.unreadCount);
      if (filter === 'unread') {
        pagination.current = null;
        setState(previous => ({ ...previous, items: [], pagination: null }));
      } else setState(previous => ({ ...previous, items: previous.items.map(item => ({ ...item, read: true })) }));
    } catch (cause) {
      failed = true;
      if (focused.current && epoch === focusEpoch.current && version === getAuthSessionVersion()) {
        setState(previous => ({ ...previous, actionError: notificationError(cause) }));
        void useNotificationStore.getState().refreshUnreadCount();
      }
    } finally {
      mutating.current = false;
      if (focused.current && version === getAuthSessionVersion()) {
        setState(previous => ({ ...previous, busyId: null }));
        if (epoch !== focusEpoch.current) void refreshCurrentFilter.current?.();
        else if (failed) void load('refresh', true);
        else if (filter === 'unread' && (useNotificationStore.getState().unreadCount ?? 0) > 0) void load('refresh');
      }
    }
  };

  const approve = async (item: NotificationItem) => {
    const detail = item.leaveRequest;
    if (!detail?.canApprove || detail.request.status !== 'PENDING' || loading.current || mutating.current || !focused.current) return;
    mutating.current = true;
    const epoch = focusEpoch.current, version = getAuthSessionVersion();
    const current = () => focused.current && epoch === focusEpoch.current && version === getAuthSessionVersion();
    let committed = false;
    setState(previous => ({ ...previous, busyId: item.id, actionError: '', notice: '' }));
    try {
      const result = await leaveService.decide(detail.request.id, 'APPROVED', undefined, detail.updatedAt);
      notificationData(result); committed = true;
      if (!current()) return;
      setState(previous => ({ ...previous, notice: result.message || 'Đã phê duyệt đơn.' }));
      const updated = notificationData(await notificationService.markAsRead(item.id));
      if (!current()) return;
      useNotificationStore.getState().setUnreadCount(updated.unreadCount);
      setState(previous => ({ ...previous, items: filter === 'unread' ? previous.items.filter(row => row.id !== item.id) :
        previous.items.map(row => row.id === item.id ? updated.item : row) }));
    } catch (cause) {
      if (current()) setState(previous => ({ ...previous, actionError: committed
        ? 'Đã duyệt đơn; chưa cập nhật được thông báo. Vui lòng làm mới.' : notificationError(cause) }));
    } finally {
      mutating.current = false;
      if (focused.current && version === getAuthSessionVersion()) {
        setState(previous => ({ ...previous, busyId: null }));
        void refreshCurrentFilter.current?.(true);
      }
    }
  };

  return { ...state, reload: () => load('refresh'), loadMore: () => load('more'), markRead, markAllRead, approve };
}
