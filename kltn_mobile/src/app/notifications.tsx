import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ProfileButton as Button, ProfileFeedback as Feedback } from '@/components/profile-ui';
import { NotificationRow } from '@/components/notification-row';
import { NotificationPermission } from '@/components/notification-permission';
import { NotificationMenuAction, NotificationSheet } from '@/components/notification-sheet';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useNotifications } from '@/hooks/use-notifications';
import { notificationWebUrl } from '@/services/notification.service';
import { useNotificationStore } from '@/stores/notification.store';
import { notificationCategory, notificationDestination, notificationDisplayTitle, notificationSections, notificationTimestamp } from '@/utils/notifications';
import type { NotificationCategory, NotificationItem } from '@/utils/types';

type NotificationTab = NotificationCategory | 'unread';
const tabs: { key: NotificationTab; label: string; icon?: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'all', label: 'Tất cả' },
  { key: 'attendance', label: 'Chấm công & Ca', icon: 'finger-print-outline' },
  { key: 'leave', label: 'Đơn từ & Phê duyệt', icon: 'file-tray-full-outline' },
  { key: 'tasks', label: 'Công việc', icon: 'checkbox-outline' },
  { key: 'unread', label: 'Chưa đọc', icon: 'mail-unread-outline' },
];

export default function NotificationsScreen() {
  const theme = useTheme();
  const [tab, setTab] = useState<NotificationTab>('all');
  const filter = tab === 'unread' ? 'unread' : 'all';
  const category = tab === 'unread' ? 'all' : tab;
  const inbox = useNotifications(filter, category);
  const unreadCount = useNotificationStore(state => state.unreadCount);
  const [sheet, setSheet] = useState<{ mode: 'menu' | 'detail'; item: NotificationItem } | null>(null);
  const [linkError, setLinkError] = useState('');
  const interaction = useRef(0);
  const busy = inbox.loading || inbox.refreshing || inbox.loadingMore || Boolean(inbox.busyId);
  const sections = notificationSections(inbox.items);
  const hasHiddenUnread = category === 'all' && Boolean(unreadCount);

  useFocusEffect(useCallback(() => () => { interaction.current++; setSheet(null); setLinkError(''); }, []));
  const closeSheet = () => { interaction.current++; setSheet(null); setLinkError(''); };

  const openItem = async (item: NotificationItem) => {
    const id = ++interaction.current;
    setLinkError('');
    const updated = await inbox.markRead(item);
    if (!updated || id !== interaction.current) return;
    const destination = notificationDestination(updated);
    if (destination) { closeSheet(); router.push(destination.href); }
    else setSheet({ mode: 'detail', item: updated });
  };

  const markSelectedRead = async (item: NotificationItem) => {
    const id = ++interaction.current;
    const updated = await inbox.markRead(item);
    if (updated && id === interaction.current) closeSheet();
  };
  const destination = sheet ? notificationDestination(sheet.item) : null;
  const webUrl = sheet?.item.link ? notificationWebUrl(sheet.item.link) : null;

  return <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={[styles.page, { backgroundColor: theme.background }]}>
    <View style={styles.container}>
      <View style={[styles.header, { backgroundColor: theme.background }]}>
        <View style={styles.headerStart}>
          <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => {
            if (router.canGoBack()) router.back(); else router.replace('/(tabs)');
          }} style={styles.backButton}>
            <Ionicons name="arrow-back" size={21} color={theme.text} />
          </Pressable>
          <View style={styles.heading}>
            <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: theme.text }]}>Thông báo</Text>
            {unreadCount !== null && unreadCount > 0 ? <View style={[styles.newBadge, { backgroundColor: theme.dangerIconSurface }]}>
              <Text accessibilityLiveRegion="polite" style={[styles.count, { color: theme.error }]}>{unreadCount} mới</Text>
            </View> : null}
          </View>
        </View>
        {unreadCount !== null && unreadCount > 0 ? <Pressable accessibilityRole="button" accessibilityLabel="Đọc tất cả thông báo"
          disabled={busy} accessibilityState={{ disabled: busy, busy: inbox.busyId === 'all' }}
          onPress={() => { void inbox.markAllRead(); }} style={styles.readAll}>
          {inbox.busyId === 'all' ? <ActivityIndicator color={BrandColors.primary} /> :
            <Text style={[styles.action, { color: BrandColors.primary, opacity: busy ? 0.5 : 1 }]}>Đọc tất cả</Text>}
        </Pressable> : null}
      </View>
      <View style={[styles.filterBar, { backgroundColor: theme.background, borderBottomColor: theme.attendanceBorder }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          <View accessibilityRole="tablist" style={styles.filterTabs}>
            {tabs.map(({ key, label, icon }) => <Pressable key={key} accessibilityRole="tab"
              accessibilityState={{ selected: tab === key, disabled: busy }} disabled={busy}
              onPress={() => { closeSheet(); setTab(key); }}
              style={({ pressed }) => [styles.filter, { backgroundColor: tab === key ?
                pressed ? BrandColors.primaryPressed : BrandColors.primary : pressed ? theme.pressedCardSurface : theme.taskCategorySurface }]}>
              {icon ? <Ionicons name={icon} size={14} color={tab === key ? BrandColors.onPrimary : theme.shortcutIcon} /> : null}
              <Text style={[styles.filterText, { color: tab === key ? BrandColors.onPrimary : theme.textSecondary }]}>{label}</Text>
              {key === 'all' && unreadCount !== null && unreadCount > 0 ?
                <View style={[styles.tabBadge, { backgroundColor: tab === key ? BrandColors.primaryPressed : theme.pressedCardSurface }]}>
                  <Text style={[styles.tabCount, { color: tab === key ? BrandColors.onPrimary : theme.taskCategoryText }]}>{unreadCount}</Text>
                </View> : null}
            </Pressable>)}
          </View>
        </ScrollView>
      </View>
      <NotificationPermission />
      {inbox.notice ? <View style={styles.feedback}><Feedback message={inbox.notice} /></View> : null}
      {inbox.actionError || (inbox.items.length && inbox.error) ? <View style={styles.feedback}>
        <Feedback message={inbox.actionError || inbox.error} error />
      </View> : null}
      <View style={[styles.listWrapper, { backgroundColor: theme.attendanceSurface }]}>
        <SectionList sections={sections} keyExtractor={item => item.id} stickySectionHeadersEnabled={false}
          extraData={inbox.busyId}
          renderSectionHeader={({ section }) => <View style={styles.sectionHeader}>
            <View style={styles.sectionHeading}>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.notificationHeading }]}>{section.title}</Text>
              {section.unreadCount > 0 ? <View style={[styles.sectionDot, { backgroundColor: BrandColors.primary }]} /> : null}
            </View>
            <Text style={[styles.sectionMeta, { color: theme.textSecondary }]}>{section.unreadCount > 0 ? 'Chưa đọc' : 'Đã đọc'}</Text>
          </View>}
          renderItem={({ item }) => <NotificationRow item={item} busy={inbox.busyId === item.id} disabled={busy}
            onOpen={() => { void openItem(item); }} onDetails={() => { void openItem(item); }}
            onApprove={() => { void inbox.approve(item); }}
            onMenu={() => { interaction.current++; setLinkError(''); setSheet({ mode: 'menu', item }); }} />}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          contentContainerStyle={[styles.listContent, !inbox.items.length && styles.emptyList]}
          refreshControl={<RefreshControl refreshing={inbox.refreshing} onRefresh={() => { if (!inbox.busyId) void inbox.reload(); }}
            tintColor={BrandColors.primary} colors={[BrandColors.primary]} />}
          onEndReachedThreshold={0.3} onEndReached={() => { if (!inbox.moreError && !inbox.error && !busy) void inbox.loadMore(); }}
          ListEmptyComponent={inbox.loading || inbox.refreshing ? <View style={styles.empty}>
            <ActivityIndicator accessibilityLabel="Đang tải thông báo" color={BrandColors.primary} />
          </View> : inbox.error ? <View style={styles.empty}>
            <Feedback message={inbox.error} error /><Button title="Thử lại" secondary onPress={() => { void inbox.reload(); }} />
          </View> : !inbox.pagination?.hasMore ? <View style={styles.empty}>
            <Ionicons name="notifications-outline" size={28} color={theme.textSecondary} />
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>{hasHiddenUnread ? 'Có thông báo mới. Làm mới để xem.' :
              filter === 'unread' ? 'Không có thông báo chưa đọc' : category === 'all' ? 'Chưa có thông báo' : 'Chưa có thông báo trong mục này'}</Text>
            {hasHiddenUnread ? <Button title="Làm mới" secondary onPress={() => { void inbox.reload(); }} /> : null}
          </View> : undefined}
          ListFooterComponent={inbox.loadingMore ? <ActivityIndicator style={styles.footer} accessibilityLabel="Đang tải thêm thông báo" color={BrandColors.primary} /> :
            inbox.moreError ? <View style={styles.footer}><Feedback message={inbox.moreError} error />
              <Button title="Thử lại" secondary disabled={busy} onPress={() => { void inbox.loadMore(); }} />
            </View> : inbox.pagination?.hasMore ? <View style={styles.footer}>
              <Button title="Xem thêm" secondary disabled={busy} onPress={() => { void inbox.loadMore(); }} />
            </View> : undefined} />
      </View>
    </View>
    {sheet ? <NotificationSheet title={sheet.mode === 'menu' ? 'Tùy chọn' : 'Thông báo'} menu={sheet.mode === 'menu'} onClose={closeSheet}>
      {sheet.mode === 'detail' ? <>
        <Text selectable style={[styles.detailTitle, { color: theme.text }]}>{notificationDisplayTitle(sheet.item.title)}</Text>
        <Text style={[styles.detailMeta, { color: theme.textSecondary }]}>{notificationCategory(sheet.item.type)} · {notificationTimestamp(sheet.item.createdAt)}</Text>
        {sheet.item.body ? <Text selectable style={[styles.detailBody, { color: theme.text }]}>{sheet.item.body}</Text> : null}
        {destination ? <Button title={destination.label} disabled={busy} onPress={() => { void openItem(sheet.item); }} /> : webUrl ?
          <Button title="Xem trên web" disabled={busy} onPress={() => {
            void Linking.openURL(webUrl).catch(() => setLinkError('Không thể mở liên kết. Vui lòng thử lại.'));
          }} /> : null}
      </> : <>
        <NotificationMenuAction title="Xem chi tiết" icon="eye-outline" divider={!sheet.item.read} disabled={busy}
          busy={inbox.busyId === sheet.item.id} onPress={() => { void openItem(sheet.item); }} />
        {!sheet.item.read ? <NotificationMenuAction title="Đánh dấu đã đọc" icon="checkmark-done-outline" disabled={busy}
          onPress={() => { void markSelectedRead(sheet.item); }} /> : null}
      </>}
      {linkError || inbox.actionError ? <Feedback message={linkError || inbox.actionError} error /> : null}
    </NotificationSheet> : null}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center' },
  container: { flex: 1, width: '100%' },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingHorizontal: 6, gap: 4 },
  headerStart: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  title: { fontSize: 17, fontWeight: '700' },
  newBadge: { borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 },
  count: { fontSize: 10, fontWeight: '700' },
  readAll: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  action: { fontSize: 12, fontWeight: '600' },
  filterBar: { paddingVertical: Spacing.two, borderBottomWidth: 1 },
  filters: { paddingHorizontal: Spacing.three },
  filterTabs: { flexDirection: 'row', gap: Spacing.two },
  filter: { minHeight: 34, borderRadius: 18, paddingHorizontal: 12, flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center' },
  filterText: { fontSize: 12, fontWeight: '600' },
  tabBadge: { borderRadius: 8, minWidth: 18, paddingHorizontal: 4, paddingVertical: 1, alignItems: 'center' },
  tabCount: { fontSize: 10, fontWeight: '700' },
  feedback: { paddingHorizontal: Spacing.four },
  listWrapper: { flex: 1 },
  listContent: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.four },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two,
    paddingTop: 20, paddingBottom: 12 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  sectionDot: { width: 5, height: 5, borderRadius: 3 },
  sectionMeta: { fontSize: 10 },
  separator: { height: 12 },
  emptyList: { flexGrow: 1 },
  empty: { flex: 1, padding: Spacing.four, alignItems: 'center', justifyContent: 'center', gap: Spacing.three },
  emptyText: { fontSize: 14, textAlign: 'center' },
  footer: { padding: Spacing.three, gap: Spacing.two },
  detailTitle: { fontSize: 18, lineHeight: 26, fontWeight: '600' },
  detailMeta: { fontSize: 13, lineHeight: 20 },
  detailBody: { fontSize: 16, lineHeight: 24 },
});
