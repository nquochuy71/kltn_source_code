import React, { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ChatAvatar, ChatStatus } from '@/components/chat-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useChatInbox } from '@/hooks/use-chat';
import { useTheme } from '@/hooks/use-theme';
import { useChatStore } from '@/stores/chat.store';
import { chatDate, chatPreview, chatTime } from '@/utils/chat';
import type { ChatConversation, ChatUser } from '@/utils/types';

function openConversation(id: string) { router.push({ pathname: '/chat/[id]', params: { id } }); }

export default function ChatScreen() {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const inbox = useChatInbox(query);
  const unreadCounts = useChatStore(state => state.counts);
  const busy = Boolean(inbox.busyId);
  const separator = () => <View style={[styles.separator, { backgroundColor: theme.border }]} />;
  const renderUser = ({ item }: { item: ChatUser }) => <View style={[styles.row, { backgroundColor: theme.background }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Nhắn tin cho ${item.name}`}
      disabled={busy || inbox.searchPending}
      onPress={() => { void inbox.open(item.id).then(conversation => { if (conversation) openConversation(conversation.id); }); }}
      style={({ pressed }) => [styles.userMain, { opacity: pressed ? 0.7 : 1 }]}>
      <ChatAvatar name={item.name} />
      <View style={styles.rowText}>
        <Text style={[styles.name, { color: theme.text }]}>{item.name}</Text>
        <Text numberOfLines={1} style={[styles.preview, { color: theme.textSecondary }]}>{item.position || item.department || item.email}</Text>
      </View>
      {inbox.busyId === item.id ? <ActivityIndicator color={BrandColors.primary} /> : null}
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={`Xem hồ sơ ${item.name}`}
      onPress={() => router.push({ pathname: '/employees/[id]', params: { id: item.id } })} style={styles.profileAction}>
      <Ionicons name="person-circle-outline" size={25} color={BrandColors.primary} accessible={false} />
    </Pressable>
  </View>;
  const renderConversation = ({ item }: { item: ChatConversation }) => {
    const name = item.participant?.name || 'Tài khoản đã ngừng hoạt động';
    const timestamp = item.lastMessageAt;
    const unread = unreadCounts[item.id] || 0;
    return <Pressable accessibilityRole="button" accessibilityLabel={`Mở hội thoại với ${name}`} onPress={() => openConversation(item.id)}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.backgroundElement : theme.background }]}>
      <ChatAvatar name={name} />
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[styles.name, { color: theme.text, fontWeight: unread ? '700' : '500' }]}>{name}</Text>
        <Text testID={`chat-preview-${item.id}`} numberOfLines={1} style={[styles.preview, { color: unread ? theme.text : theme.textSecondary,
          fontWeight: unread ? '700' : '400' }]}>
          {item.lastMessage?.isMine ? 'Bạn: ' : ''}{chatPreview(item.lastMessage)}
        </Text>
      </View>
      <View style={styles.rowMeta}>
        {timestamp ? <Text style={[styles.time, { color: theme.textSecondary }]}>
          {chatDate(timestamp) === chatDate(new Date().toISOString()) ? chatTime(timestamp) : chatDate(timestamp).replace(/\/\d{4}$/, '')}
        </Text> : null}
        {unread > 0 ? <View testID={`chat-unread-${item.id}`} accessibilityLabel={`${unread} tin nhắn chưa đọc`}
          style={[styles.badge, { backgroundColor: theme.unreadBadge }]}>
          <Text style={[styles.badgeText, { color: theme.onUnreadBadge }]}>{unread > 99 ? '99+' : unread}</Text>
        </View> : null}
      </View>
    </Pressable>;
  };
  const empty = <ChatStatus loading={inbox.loading || inbox.searchPending} error={Boolean(inbox.error)}
    message={inbox.loading || inbox.searchPending ? 'Đang tải...' : inbox.error || (inbox.searching ?
      query.trim().length < 2 ? 'Nhập ít nhất 2 ký tự để tìm đồng nghiệp.' : 'Không tìm thấy đồng nghiệp.' : 'Chưa có hội thoại. Tìm đồng nghiệp để bắt đầu.')}
    retry={inbox.error ? inbox.reload : undefined} />;
  return <SafeAreaView edges={['top', 'left', 'right']} style={[styles.fill, { backgroundColor: theme.background }]}>
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Chat</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Mở danh bạ nhân viên" onPress={() => router.push('/employees')}
        style={({ pressed }) => [styles.directoryButton, { backgroundColor: pressed ? theme.backgroundElement : theme.brandSurface }]}>
        <Ionicons name="people-outline" size={19} color={BrandColors.primary} />
        <Text style={styles.directoryLabel}>Danh bạ</Text>
      </Pressable>
    </View>
    <View style={[styles.search, { borderColor: theme.border }]}>
      <Ionicons name="search-outline" size={20} color={theme.textSecondary} accessible={false} />
      <TextInput accessibilityLabel="Tìm đồng nghiệp" placeholder="Tìm đồng nghiệp" value={query} onChangeText={setQuery}
        maxLength={100} autoCapitalize="none" autoCorrect={false} placeholderTextColor={theme.textSecondary}
        style={[styles.input, { color: theme.text }]} />
      {query ? <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" onPress={() => setQuery('')} style={styles.clear}>
        <Ionicons name="close-outline" size={22} color={theme.textSecondary} />
      </Pressable> : null}
    </View>
    {inbox.error && (inbox.searching ? inbox.users.length : inbox.conversations.length) ?
      <ChatStatus message={inbox.error} error retry={inbox.reload} /> : null}
    {inbox.searching ? <FlatList data={inbox.searchPending ? [] : inbox.users} keyExtractor={item => item.id} renderItem={renderUser}
      keyboardShouldPersistTaps="handled" ItemSeparatorComponent={separator} ListEmptyComponent={empty} /> :
      <FlatList data={inbox.conversations} keyExtractor={item => item.id} renderItem={renderConversation}
        keyboardShouldPersistTaps="handled" ItemSeparatorComponent={separator} ListEmptyComponent={empty}
        onEndReachedThreshold={0.3} onEndReached={() => { if (!inbox.moreError) void inbox.loadMore(); }}
        ListFooterComponent={inbox.loadingMore ? <ChatStatus loading message="Đang tải hội thoại..." /> : inbox.moreError ?
          <ChatStatus message={inbox.moreError} error retry={() => { void inbox.loadMore(); }} /> : undefined} />}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  heading: { paddingHorizontal: Spacing.four, paddingTop: Spacing.four, paddingBottom: Spacing.three, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  title: { flex: 1, fontSize: 24, fontWeight: '700' },
  directoryButton: { minHeight: 44, paddingHorizontal: Spacing.two, borderRadius: Spacing.two, flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  directoryLabel: { color: BrandColors.primary, fontSize: 12, fontWeight: '700' },
  search: { marginHorizontal: Spacing.three, marginBottom: Spacing.three, borderWidth: 1, borderRadius: Spacing.two,
    flexDirection: 'row', alignItems: 'center', paddingLeft: Spacing.three, gap: Spacing.two },
  input: { flex: 1, minWidth: 0, height: 48, fontSize: 15, outlineWidth: 0 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three, minHeight: 80 },
  userMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 48 },
  profileAction: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0, gap: Spacing.one },
  rowMeta: { alignItems: 'flex-end', gap: Spacing.one, minWidth: 36 },
  badge: { minWidth: 18, height: 18, paddingHorizontal: Spacing.one, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 10, lineHeight: 14, fontWeight: '700' },
  name: { fontSize: 16, fontWeight: '600' },
  preview: { fontSize: 14, lineHeight: 20 },
  time: { fontSize: 12 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 76 },
});
