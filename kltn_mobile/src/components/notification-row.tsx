import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { LeaveRequestSummary } from '@/components/leave-request-summary';
import { notificationCardTime, notificationDestination, notificationDisplayTitle, notificationKind } from '@/utils/notifications';
import type { NotificationItem } from '@/utils/types';

export function NotificationRow({ item, busy, disabled, onOpen, onDetails, onMenu, onApprove }: {
  item: NotificationItem; busy: boolean; disabled: boolean;
  onOpen: () => void; onDetails: () => void; onMenu: () => void; onApprove: () => void;
}) {
  const theme = useTheme();
  const title = notificationDisplayTitle(item.title);
  const kind = notificationKind(item.type);
  const destination = notificationDestination(item);
  const approval = Boolean(item.leaveRequest?.canApprove && item.leaveRequest.request.status === 'PENDING' ||
    item.leaveRequest?.canReviewCancellation && item.leaveRequest.request.status === 'CANCEL_REQUESTED');
  const reminder = item.type === 'TASK_REMINDER';
  const accent = item.read ? theme.textSecondary : reminder ? theme.warning :
    kind === 'tasks' || kind === 'system' ? theme.taskCategoryText : BrandColors.primary;
  const iconSurface = item.read ? theme.taskCategorySurface : reminder ? theme.warningSurface :
    kind === 'tasks' || kind === 'system' ? theme.taskCategorySurface : theme.brandSurface;
  const icon: React.ComponentProps<typeof Ionicons>['name'] = approval ? 'file-tray-full' :
    kind === 'attendance' ? 'finger-print-outline' : reminder ? 'time' :
    kind === 'tasks' ? 'checkbox-outline' : kind === 'leave' ? 'checkmark-circle-outline' : 'notifications-outline';

  return <View style={[styles.card, { backgroundColor: item.read ? theme.notificationReadSurface : theme.background,
    borderColor: !item.read && approval ? theme.taskReviewBorder : theme.attendanceBorder }]}>
    <Pressable onPress={onOpen} onLongPress={onMenu} disabled={disabled} accessibilityRole="button"
      accessibilityLabel={`${item.read ? 'Đã đọc' : 'Chưa đọc'}. ${title}`}
      accessibilityHint="Mở thông báo. Nhấn giữ để xem tùy chọn."
      accessibilityActions={[{ name: 'longpress', label: 'Tùy chọn thông báo' }]}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'longpress') onMenu(); }}
      accessibilityState={{ disabled, busy }}
      style={({ pressed }) => [styles.main, { backgroundColor: pressed ? theme.pressedCardSurface : undefined }]}>
      <View style={[styles.icon, { backgroundColor: iconSurface }]}>
        <Ionicons name={icon} size={22} color={accent} />
        {!item.read ? <View style={[styles.dot, { backgroundColor: BrandColors.primary, borderColor: theme.background }]} /> : null}
      </View>
      <View style={styles.content}>
        <View style={styles.metaRow}>
          {busy ? <ActivityIndicator size="small" color={BrandColors.primary} /> :
            <Text style={[styles.time, { color: theme.textSecondary }]}>{notificationCardTime(item)}</Text>}
        </View>
        <Text numberOfLines={3} style={[styles.title, { color: item.read ? theme.textSecondary : theme.text,
          fontWeight: item.read ? '500' : '600' }]}>{title}</Text>
        {item.body && !item.leaveRequest && item.entityType !== 'LeaveRequest' ? <Text numberOfLines={4} style={[styles.body, { color: theme.textSecondary }]}>{item.body}</Text> : null}
      </View>
    </Pressable>
    {item.leaveRequest ? <View style={styles.summary}><LeaveRequestSummary request={item.leaveRequest.request} disabled={disabled} compact /></View> : null}
    {item.entityType === 'LeaveRequest' && destination ? <View style={[styles.actions, { borderTopColor: theme.attendanceBorder }]}>
      {item.leaveRequest?.canApprove && item.leaveRequest.request.status === 'PENDING' ? <Pressable onPress={onApprove} disabled={disabled} accessibilityRole="button"
        accessibilityLabel={`Duyệt nhanh đơn của ${item.leaveRequest.request.userName}`} accessibilityState={{ disabled, busy }}
        style={({ pressed }) => [styles.primaryAction, { backgroundColor: pressed ? BrandColors.primaryPressed : BrandColors.primary }]}>
        {busy ? <ActivityIndicator size="small" color={BrandColors.onPrimary} /> : <Ionicons name="checkmark-circle-outline" size={17} color={BrandColors.onPrimary} />}
        <Text style={[styles.actionText, { color: BrandColors.onPrimary }]}>Duyệt nhanh</Text>
      </Pressable> : null}
      <Pressable onPress={onDetails} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Chi tiết: ${title}`}
        accessibilityState={{ disabled }} style={({ pressed }) => [styles.linkAction, styles.detailAction,
          { backgroundColor: pressed ? theme.pressedCardSurface : undefined }]}>
        <Text style={[styles.actionText, { color: BrandColors.primary }]}>Chi tiết</Text>
        <Ionicons name="chevron-forward" size={14} color={BrandColors.primary} />
      </Pressable>
    </View> : kind === 'tasks' && destination ? <Pressable onPress={onOpen} disabled={disabled}
      accessibilityRole="button" accessibilityLabel={`Xem công việc: ${title}`} accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.linkAction, styles.taskAction, { backgroundColor: pressed ? theme.pressedCardSurface : undefined }]}>
      <Text style={[styles.actionText, { color: BrandColors.primary }]}>Xem task</Text>
      <Ionicons name="chevron-forward" size={14} color={BrandColors.primary} />
    </Pressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  main: { flexDirection: 'row', alignItems: 'flex-start', padding: 14, gap: 10 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 0, right: 0, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
  content: { flex: 1, minWidth: 0, gap: Spacing.one },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  time: { fontSize: 10, lineHeight: 15, flexShrink: 1, textAlign: 'right' },
  title: { fontSize: 14, lineHeight: 20 },
  body: { fontSize: 13, lineHeight: 20 },
  summary: { paddingHorizontal: 14, paddingBottom: 12 },
  actions: { flexDirection: 'row', gap: Spacing.two, marginLeft: 62, marginRight: 14,
    paddingVertical: 12, borderTopWidth: 1 },
  primaryAction: { flex: 1, minHeight: 40, borderRadius: 7, flexDirection: 'row', gap: 5,
    paddingHorizontal: Spacing.two, alignItems: 'center', justifyContent: 'center' },
  detailAction: { minHeight: 40, marginLeft: 'auto' },
  actionText: { fontSize: 12, fontWeight: '600' },
  linkAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: Spacing.one },
  taskAction: { minHeight: 36, paddingHorizontal: 14, paddingBottom: Spacing.two },
});
