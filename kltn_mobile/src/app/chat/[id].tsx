import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ChatAvatar, ChatStatus } from '@/components/chat-ui';
import { ChatAttachment } from '@/components/chat-attachment';
import { VoiceInputButton } from '@/components/voice-input-button';
import { ProfileButton } from '@/components/profile-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useChatThread } from '@/hooks/use-chat';
import { useDictation } from '@/hooks/use-dictation';
import { useTheme } from '@/hooks/use-theme';
import { chatService } from '@/services/chat.service';
import { googleService } from '@/services/google.service';
import { chatPickedFileSize, downloadChatAttachment, openChatAttachment, releaseChatFiles } from '@/services/chat-files';
import { CHAT_MESSAGE_MAX_LENGTH, chatData, chatDate, chatError, chatFileName, chatMeetUrl, chatTime, validateChatFiles } from '@/utils/chat';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { ChatMessage, ChatPickedFile } from '@/utils/types';

export default function ChatConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversationId = typeof id === 'string' ? id : '';
  return <ChatThread key={conversationId} id={conversationId} />;
}

function ChatThread({ id }: { id: string }) {
  const theme = useTheme();
  const thread = useChatThread(id);
  const [draft, setDraft] = useState('');
  const [linkError, setLinkError] = useState('');
  const [fileError, setFileError] = useState('');
  const [files, setFiles] = useState<ChatPickedFile[]>([]);
  const [picking, setPicking] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [downloading, setDownloading] = useState('');
  const alive = useRef(true), pickerBusy = useRef(false), uploadBusy = useRef(false), downloadBusy = useRef(false);
  const queuedFiles = useRef<ChatPickedFile[]>([]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; if (!uploadBusy.current) releaseChatFiles(queuedFiles.current); };
  }, []);
  const list = useRef<FlatList<ChatMessage>>(null);
  const participant = thread.conversation?.participant;
  const name = participant?.name || 'Hội thoại';
  const busy = thread.sending || thread.creatingMeet || picking || connectingGoogle;
  const ready = !thread.loading && Boolean(thread.conversation);
  const canSend = ready && !busy && (Boolean(draft.trim()) || files.length > 0);
  const dictation = useDictation(draft, setDraft, ready && !busy, thread.conversation?.uploadLimits.messageMaxLength ?? CHAT_MESSAGE_MAX_LENGTH);
  const replaceFiles = (next: ChatPickedFile[]) => { queuedFiles.current = next; setFiles(next); };
  const pickFiles = async () => {
    if (busy || pickerBusy.current || !thread.conversation) return;
    dictation.cancel();
    const version = getAuthSessionVersion();
    pickerBusy.current = true; setPicking(true); setFileError('');
    let picked: ChatPickedFile[] = [];
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true, base64: false });
      if (result.canceled) return;
      picked = result.assets;
      if (!alive.current || version !== getAuthSessionVersion()) { releaseChatFiles(picked); return; }
      picked = picked.filter(file => !queuedFiles.current.some(existing => existing.uri === file.uri));
      const normalized = picked.map(file => ({ ...file, name: chatFileName(file.name), size: chatPickedFileSize(file) }));
      const next = [...queuedFiles.current, ...normalized];
      const error = validateChatFiles(next, thread.conversation.uploadLimits);
      if (error) { releaseChatFiles(picked); setFileError(error); return; }
      replaceFiles(next);
    } catch (error) { releaseChatFiles(picked); if (alive.current && version === getAuthSessionVersion()) setFileError(chatError(error)); }
    finally { pickerBusy.current = false; if (alive.current) setPicking(false); }
  };
  const send = async () => {
    const sentDraft = draft;
    const sentFiles = files;
    if (!canSend || uploadBusy.current) return;
    dictation.cancel();
    uploadBusy.current = true; setFileError('');
    try {
      if (!await thread.send(sentDraft, sentFiles)) return;
      releaseChatFiles(sentFiles);
      if (!alive.current) return;
      replaceFiles([]); setDraft(current => current === sentDraft ? '' : current);
      list.current?.scrollToOffset({ offset: 0, animated: true });
    } finally { uploadBusy.current = false; if (!alive.current) releaseChatFiles(sentFiles); }
  };
  const download = async (attachmentId: string, save = false) => {
    if (downloadBusy.current) return;
    const version = getAuthSessionVersion();
    downloadBusy.current = true; setDownloading(attachmentId); setFileError('');
    try {
      const data = chatData(await chatService.getAttachment(attachmentId));
      if (!alive.current || version !== getAuthSessionVersion()) return;
      if (save) {
        const saved = await downloadChatAttachment(data);
        if (saved && alive.current && version === getAuthSessionVersion()) Alert.alert('Đã tải xuống', 'Đã lưu tệp vào thư mục đã chọn.');
      } else await openChatAttachment(data);
    } catch (error) { if (alive.current && version === getAuthSessionVersion()) setFileError(chatError(error)); }
    finally { downloadBusy.current = false; if (alive.current) setDownloading(''); }
  };
  const openMeet = (url: string) => { setLinkError(''); void Linking.openURL(url).catch(() => {
    if (alive.current) setLinkError('Không thể mở Google Meet. Bấm vào lời mời để thử lại.');
  }); };
  const renderMessage = ({ item, index }: { item: ChatMessage; index: number }) => {
    const url = chatMeetUrl(item);
    const older = thread.items[index + 1];
    const dayStart = !older || chatDate(older.createdAt) !== chatDate(item.createdAt);
    return <View style={styles.messageRow}>
      {dayStart ? <Text style={[styles.date, { color: theme.textSecondary }]}>{chatDate(item.createdAt)}</Text> : null}
      <View style={[styles.messageGroup, item.attachments.length > 0 && styles.fileGroup, { alignSelf: item.isMine ? 'flex-end' : 'flex-start' }]}>
      {item.content || item.type === 'SYSTEM' || url ? <View testID={`chat-bubble-${item.id}`} style={[styles.bubble, { borderColor: theme.border, backgroundColor: theme.background }]}>
        {item.type === 'SYSTEM' ? <Text style={[styles.meta, { color: theme.textSecondary }]}>Hệ thống</Text> : null}
        {item.content ? <Text selectable style={[styles.message, { color: theme.text }]}>{item.content}</Text> : null}
        {url ? <Pressable accessibilityRole="button" accessibilityLabel="Tham gia ngay" accessibilityHint="Mở Google Meet"
          hitSlop={6} onPress={() => openMeet(url)} style={({ pressed }) => [styles.joinMeet,
            { backgroundColor: pressed ? BrandColors.primaryPressed : BrandColors.primary }]}>
          <Text style={styles.joinMeetText}>Tham gia ngay</Text>
          <Ionicons name="open-outline" size={14} color={BrandColors.onPrimary} accessible={false} />
        </Pressable> : null}
      </View> : null}
      {item.attachments.map(file => <ChatAttachment key={file.id} file={file} disabled={Boolean(downloading)} busy={downloading === file.id}
        onOpen={() => { void download(file.id); }} onDownload={() => { void download(file.id, true); }} />)}
      <Text testID={`chat-time-${item.id}`} style={[styles.meta, { color: theme.textSecondary }]}>{chatTime(item.createdAt)}</Text>
      </View>
    </View>;
  };
  return <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại Chat" style={styles.iconButton} onPress={() => {
          if (router.canGoBack()) router.back(); else router.replace('/(tabs)/chat');
        }}><Ionicons name="chevron-back" size={24} color={theme.text} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Xem hồ sơ ${name}`}
          disabled={!participant} style={styles.headerPerson}
          onPress={() => { if (participant) router.push({ pathname: '/employees/[id]', params: { id: participant.id } }); }}>
          <ChatAvatar name={name} />
          <View style={styles.headerText}>
            <Text accessibilityRole="header" numberOfLines={1} style={[styles.name, { color: theme.text }]}>{name}</Text>
            {participant ? <Text numberOfLines={1} style={[styles.meta, { color: theme.textSecondary }]}>
              {participant.position || participant.department || participant.email}
            </Text> : null}
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Tệp đã gửi trong hội thoại" disabled={!ready || busy}
          accessibilityState={{ disabled: !ready || busy }} style={styles.iconButton}
          onPress={() => router.push({ pathname: '/chat/attachments/[id]', params: { id } })}>
          <Ionicons name="documents-outline" size={23} color={!ready || busy ? theme.textSecondary : BrandColors.primary} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Gọi Google Meet" disabled={!ready || busy}
          accessibilityState={{ disabled: !ready || busy, busy: thread.creatingMeet }} style={styles.iconButton}
          onPress={() => { void thread.createMeet().then(message => { if (message && alive.current) {
            list.current?.scrollToOffset({ offset: 0, animated: true }); const url = chatMeetUrl(message); if (url) openMeet(url);
          } }); }}>
          {thread.creatingMeet ? <ActivityIndicator color={BrandColors.primary} /> :
            <Ionicons name="videocam-outline" size={24} color={!ready || busy ? theme.textSecondary : BrandColors.primary} />}
        </Pressable>
      </View>
      {thread.error ? <ChatStatus message={thread.error} error retry={thread.reload} /> : null}
      {thread.readError ? <ChatStatus message={thread.readError} error retry={thread.reload} /> : null}
      {thread.loadingMore ? <ChatStatus message="Đang tải tin nhắn cũ..." loading /> : thread.moreError ?
        <ChatStatus message={thread.moreError} error retry={() => { void thread.loadMore(); }} /> : null}
      {thread.loading ? <View style={styles.center}><ChatStatus message="Đang tải tin nhắn..." loading /></View> :
        !thread.items.length ? <View testID="chat-empty" style={styles.center}>
          {!thread.error ? <ChatStatus message="Chưa có tin nhắn. Bắt đầu cuộc trò chuyện." /> : null}
        </View> :
        <FlatList ref={list} testID="chat-messages" data={thread.items} inverted keyExtractor={item => item.id} renderItem={renderMessage}
          contentContainerStyle={styles.messages} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          onEndReachedThreshold={0.2} onEndReached={() => { if (!thread.moreError) void thread.loadMore(); }} />}
      {thread.meetError ? <ChatStatus message={thread.meetError} error /> : null}
      {thread.needsGoogleConnection ? <View style={styles.connect}>
        <ProfileButton title={connectingGoogle ? 'Đang mở Google...' : 'Cấp quyền Google Meet'} secondary disabled={connectingGoogle} onPress={() => {
          if (connectingGoogle) return;
          const version = getAuthSessionVersion();
          setLinkError(''); setFileError(''); setConnectingGoogle(true);
          void googleService.connect(id).then(result => {
            if (result && alive.current && version === getAuthSessionVersion()) router.replace({ pathname: '/google-auth', params: result });
          }).catch(reason => {
            if (alive.current && version === getAuthSessionVersion()) setLinkError(chatError(reason));
          }).finally(() => { if (alive.current) setConnectingGoogle(false); });
        }} />
      </View> : null}
      {thread.sendError || fileError || linkError ? <ChatStatus message={thread.sendError || fileError || linkError} error /> : null}
      {files.length ? <ScrollView horizontal style={styles.queue} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.queueContent}>
        {files.map((file, index) => <View key={`${file.uri}-${index}`} style={[styles.queuedFile, { borderColor: theme.border }]}>
          <Text numberOfLines={1} style={[styles.queuedName, { color: theme.text }]}>{file.name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Bỏ tệp ${file.name}`} disabled={busy} style={styles.removeFile}
            onPress={() => { releaseChatFiles([file]); replaceFiles(files.filter((_, i) => i !== index)); setFileError(''); }}>
            <Ionicons name="close-outline" size={18} color={theme.textSecondary} />
          </Pressable>
        </View>)}
      </ScrollView> : null}
      <View style={[styles.composer, { borderTopColor: theme.border }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đính kèm tệp" disabled={!ready || busy}
          style={styles.iconButton} onPress={() => { void pickFiles(); }}>
          {picking ? <ActivityIndicator color={BrandColors.primary} /> :
            <Ionicons name="attach-outline" size={24} color={!ready || busy ? theme.textSecondary : BrandColors.primary} />}
        </Pressable>
        <TextInput accessibilityLabel="Tin nhắn" placeholder="Nhập tin nhắn" value={draft} onChangeText={dictation.changeText} multiline
          editable={!busy} maxLength={thread.conversation?.uploadLimits.messageMaxLength ?? CHAT_MESSAGE_MAX_LENGTH} placeholderTextColor={theme.textSecondary}
          style={[styles.input, { color: theme.text, borderColor: theme.border }]} />
        <VoiceInputButton dictation={dictation} disabled={!ready || busy} />
        <Pressable accessibilityRole="button" accessibilityLabel="Gửi tin nhắn" accessibilityState={{ disabled: !canSend, busy: thread.sending }}
          disabled={!canSend} onPress={() => { void send(); }}
          style={({ pressed }) => [styles.send, { backgroundColor: pressed ? BrandColors.primaryPressed : BrandColors.primary, opacity: canSend ? 1 : 0.5 }]}>
          {thread.sending ? <ActivityIndicator color={BrandColors.onPrimary} /> : <Ionicons name="send-outline" size={21} color={BrandColors.onPrimary} />}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two,
    paddingRight: Spacing.three, borderBottomWidth: StyleSheet.hairlineWidth },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerPerson: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  headerText: { flex: 1, minWidth: 0, gap: Spacing.one },
  name: { fontSize: 16, fontWeight: '600' },
  center: { flex: 1, justifyContent: 'center' },
  messages: { padding: Spacing.three, flexGrow: 1 },
  messageRow: { marginBottom: Spacing.two },
  messageGroup: { maxWidth: '86%', gap: Spacing.one, alignItems: 'flex-start' },
  fileGroup: { width: '86%', maxWidth: 320 },
  date: { textAlign: 'center', fontSize: 12, marginVertical: Spacing.two },
  bubble: { borderWidth: 1, paddingVertical: Spacing.two, paddingHorizontal: Spacing.two + Spacing.one, borderRadius: Spacing.three, gap: Spacing.two },
  message: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 12, lineHeight: 17 },
  joinMeet: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: Spacing.one, minHeight: 32, paddingHorizontal: Spacing.two + Spacing.one, paddingVertical: Spacing.two,
    borderRadius: Spacing.two },
  joinMeetText: { color: BrandColors.onPrimary, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  connect: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  queue: { flexGrow: 0, maxHeight: 56 },
  queueContent: { paddingHorizontal: Spacing.three, gap: Spacing.two, paddingVertical: Spacing.one },
  queuedFile: { flexDirection: 'row', alignItems: 'center', maxWidth: 240, borderWidth: 1, borderRadius: Spacing.two, paddingLeft: Spacing.two },
  queuedName: { flexShrink: 1, fontSize: 13 },
  removeFile: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two, padding: Spacing.three, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minWidth: 0, minHeight: 44, maxHeight: 128, borderWidth: 1, borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, fontSize: 15, lineHeight: 22, outlineWidth: 0 },
  send: { width: 44, height: 44, borderRadius: Spacing.two, alignItems: 'center', justifyContent: 'center' },
});
