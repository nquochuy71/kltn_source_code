import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { ChatAttachment } from '@/components/chat-attachment';
import { BrandColors, ScreenLayout, Spacing, TextStyles } from '@/constants/theme';
import { useChatAttachments } from '@/hooks/use-chat-attachments';
import { useTheme } from '@/hooks/use-theme';
import { chatService } from '@/services/chat.service';
import { downloadChatAttachment, openChatAttachment } from '@/services/chat-files';
import { chatData, chatError, groupChatAttachmentDays } from '@/utils/chat';
import { getAuthSessionVersion } from '@/utils/token-storage';

export default function ChatAttachmentsScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  return <ConversationFiles key={id} id={id} />;
}

function ConversationFiles({ id }: { id: string }) {
  const theme = useTheme();
  const [senderId, setSenderId] = useState('');
  const [choosingSender, setChoosingSender] = useState(false);
  const [openingId, setOpeningId] = useState('');
  const [fileError, setFileError] = useState('');
  const operation = useRef(false), alive = useRef(true);
  const files = useChatAttachments(id, senderId);
  const selectedSender = files.senders.find(sender => sender.id === senderId);
  const sections = groupChatAttachmentDays(files.data?.items ?? []);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const openFile = async (fileId: string, save: boolean) => {
    if (operation.current) return;
    const version = getAuthSessionVersion();
    operation.current = true; setOpeningId(fileId); setFileError('');
    try {
      const file = chatData(await chatService.getAttachment(fileId));
      if (!alive.current || version !== getAuthSessionVersion()) return;
      if (save) {
        const saved = await downloadChatAttachment(file);
        if (saved && alive.current && version === getAuthSessionVersion()) Alert.alert('Đã tải xuống', 'Đã lưu tệp vào thư mục đã chọn.');
      } else await openChatAttachment(file);
    } catch (error) {
      if (alive.current && version === getAuthSessionVersion()) setFileError(chatError(error));
    } finally {
      operation.current = false;
      if (alive.current) setOpeningId('');
    }
  };

  const back = () => {
    if (router.canGoBack()) router.back();
    else if (id) router.replace({ pathname: '/chat/[id]', params: { id } });
    else router.replace('/(tabs)/chat');
  };

  const retry = (action: () => void, label = 'Thử lại') => <Pressable accessibilityRole="button" onPress={action}
    style={({ pressed }) => [styles.retry, { borderColor: theme.border, backgroundColor: pressed ? theme.backgroundElement : theme.background }]}>
    <Text style={[TextStyles.button, { color: BrandColors.primary }]}>{label}</Text>
  </Pressable>;

  return <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]} edges={['top', 'left', 'right', 'bottom']}>
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại hội thoại" onPress={back} style={styles.iconButton}>
        <Ionicons name="arrow-back" size={22} color={theme.text} />
      </Pressable>
      <Text style={[styles.title, { color: theme.text }]}>Tệp đã gửi</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Làm mới danh sách tệp" disabled={files.refreshing}
        accessibilityState={{ disabled: files.refreshing, busy: files.refreshing }} onPress={files.reload} style={styles.iconButton}>
        {files.refreshing ? <ActivityIndicator size="small" color={BrandColors.primary} /> :
          <Ionicons name="refresh-outline" size={21} color={theme.text} />}
      </Pressable>
    </View>

    <View style={[styles.body, { backgroundColor: theme.attendanceSurface }]}>
      <View style={styles.toolbar}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Lọc người gửi: ${selectedSender?.name ?? 'Tất cả người gửi'}`}
          disabled={files.senders.length === 0} onPress={() => setChoosingSender(true)}
          style={({ pressed }) => [styles.filter, { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement }]}>
          <Ionicons name="person-outline" size={16} color={theme.textSecondary} />
          <Text numberOfLines={1} style={[styles.filterText, { color: theme.text }]}>{selectedSender?.name ?? 'Tất cả người gửi'}</Text>
          <Ionicons name="chevron-down" size={15} color={theme.textSecondary} />
        </Pressable>
        {files.data && <Text style={[TextStyles.body, { color: theme.textSecondary }]}>{files.data.totalItems} tệp</Text>}
      </View>

      <SectionList sections={sections} keyExtractor={file => file.id} stickySectionHeadersEnabled
        style={styles.list} contentContainerStyle={styles.listContent}
        renderSectionHeader={({ section }) => <View style={[styles.day, { backgroundColor: theme.attendanceSurface }]}>
          <Text style={[TextStyles.sectionTitle, { color: theme.text }]}>{section.title}</Text>
        </View>}
        renderItem={({ item }) => <View style={styles.file}>
          <ChatAttachment file={item} busy={openingId === item.id} disabled={Boolean(openingId)}
            onOpen={() => void openFile(item.id, false)} onDownload={() => void openFile(item.id, true)} />
        </View>}
        ListHeaderComponent={files.error || fileError ? <View style={styles.feedback}>
          <Text accessibilityRole="alert" style={[TextStyles.body, { color: theme.error }]}>{files.error || fileError}</Text>
          {files.error ? retry(files.reload) : null}
        </View> : undefined}
        ListEmptyComponent={<View style={styles.empty}>
          {files.loading ? <ActivityIndicator color={BrandColors.primary} /> : !files.error && <>
            <Ionicons name="documents-outline" size={36} color={theme.textSecondary} />
            <Text style={[TextStyles.body, styles.emptyText, { color: theme.textSecondary }]}>
              {senderId ? 'Không có tệp của người gửi này.' : 'Hội thoại chưa có tệp đính kèm.'}
            </Text>
          </>}
        </View>}
        ListFooterComponent={<View style={styles.footer}>
          {files.moreError ? <Text accessibilityRole="alert" style={[TextStyles.body, { color: theme.error }]}>{files.moreError}</Text> : null}
          {files.loadingMore ? <ActivityIndicator color={BrandColors.primary} /> :
            files.data?.nextCursor ? retry(() => void files.loadMore(), files.moreError ? 'Thử tải lại' : 'Tải thêm') : null}
        </View>} />
    </View>

    <Modal visible={choosingSender} transparent animationType="fade" onRequestClose={() => setChoosingSender(false)}>
      <View style={[styles.backdrop, { backgroundColor: theme.modalBackdrop }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng bộ lọc người gửi" onPress={() => setChoosingSender(false)} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <View style={styles.dialogHeader}>
            <Text style={[TextStyles.sectionTitle, { color: theme.text }]}>Người gửi</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={() => setChoosingSender(false)} style={styles.iconButton}>
              <Ionicons name="close" size={22} color={theme.textSecondary} />
            </Pressable>
          </View>
          <ScrollView>
            {[{ id: '', name: 'Tất cả người gửi' }, ...files.senders].map(sender => <Pressable key={sender.id}
              accessibilityRole="radio" accessibilityState={{ checked: senderId === sender.id }}
              onPress={() => { setSenderId(sender.id); setFileError(''); setChoosingSender(false); }}
              style={({ pressed }) => [styles.option, (pressed || senderId === sender.id) && { backgroundColor: theme.brandSurface }]}>
              <Text style={[TextStyles.body, styles.optionText, { color: theme.text }]}>{sender.name}</Text>
              {senderId === sender.id && <Ionicons name="checkmark" size={20} color={BrandColors.primary} />}
            </Pressable>)}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: ScreenLayout.headerHeight, flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.one, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { ...TextStyles.screenTitle, flex: 1 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  toolbar: { width: '100%', maxWidth: ScreenLayout.maxWidth, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ScreenLayout.gap, padding: ScreenLayout.padding },
  filter: { flexShrink: 1, minHeight: 40, maxWidth: '80%', borderRadius: 20, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: Spacing.two },
  filterText: { ...TextStyles.body, flexShrink: 1 },
  list: { flex: 1 },
  listContent: { width: '100%', maxWidth: ScreenLayout.maxWidth, alignSelf: 'center', flexGrow: 1, paddingHorizontal: ScreenLayout.padding, paddingBottom: ScreenLayout.padding },
  day: { paddingTop: Spacing.two, paddingBottom: Spacing.two },
  file: { paddingBottom: Spacing.two },
  feedback: { gap: Spacing.two, paddingVertical: Spacing.two },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: ScreenLayout.gap, padding: Spacing.four },
  emptyText: { textAlign: 'center' },
  footer: { alignItems: 'center', gap: Spacing.two, paddingVertical: ScreenLayout.padding },
  retry: { minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: Spacing.three, borderRadius: Spacing.two, borderWidth: 1 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.three },
  dialog: { width: '100%', maxWidth: ScreenLayout.maxWidth, maxHeight: '70%', borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  dialogHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: Spacing.three },
  option: { minHeight: 48, paddingVertical: 12, paddingHorizontal: Spacing.three, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  optionText: { flex: 1 },
});
