import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandColors, ScreenLayout, TextStyles } from '@/constants/theme';
import { AiMessageCard } from '@/components/ai-message';
import { VoiceInputButton } from '@/components/voice-input-button';
import { ChatStatus } from '@/components/chat-ui';
import { useTheme } from '@/hooks/use-theme';
import { useDictation } from '@/hooks/use-dictation';
import { aiService } from '@/services/ai.service';
import { aiData, aiError } from '@/utils/ai';
import type { AiConversationSummary, AiMessage, AiProviderName, AiProviders } from '@/utils/types';

export default function AssistantScreen() {
  const theme = useTheme();
  const [providers, setProviders] = useState<AiProviders | null>(null);
  const [provider, setProvider] = useState<AiProviderName | undefined>();
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [conversationId, setConversationId] = useState<string>();
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'history' | 'providers' | null>(null);
  const [history, setHistory] = useState<AiConversationSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false), [historyError, setHistoryError] = useState<string | null>(null);
  const flight = useRef<AbortController | null>(null), historyFlight = useRef<AbortController | null>(null), revision = useRef(0);
  const dictation = useDictation(draft, setDraft, !busy && !loading && !!providers && panel === null);

  const setup = useCallback(async (signal: AbortSignal) => {
    try {
      const data = aiData(await aiService.providers(signal));
      if (signal.aborted) return;
      setProviders(data); setProvider(data.defaultProvider ?? data.providers[0]?.provider);
    } catch (cause) { if (!signal.aborted) setError(aiError(cause)); }
    finally { if (!signal.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void aiService.providers(controller.signal).then(result => {
      const data = aiData(result);
      if (!controller.signal.aborted) { setProviders(data); setProvider(data.defaultProvider ?? data.providers[0]?.provider); }
    }).catch(cause => { if (!controller.signal.aborted) setError(aiError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  useFocusEffect(useCallback(() => () => { revision.current++; if (flight.current) setLoading(false); flight.current?.abort(); flight.current = null; historyFlight.current?.abort(); setBusy(false); }, []));

  function stop() { revision.current++; flight.current?.abort(); flight.current = null; setBusy(false); setError('Đã dừng yêu cầu. Bạn có thể mở lại hội thoại từ lịch sử để xem nội dung đã lưu.'); }
  async function loadHistory() {
    dictation.cancel();
    historyFlight.current?.abort(); const controller = new AbortController(); historyFlight.current = controller;
    setPanel('history'); setHistoryLoading(true); setHistoryError(null);
    try { const rows = aiData(await aiService.conversations(controller.signal)); if (!controller.signal.aborted) setHistory(rows); }
    catch (cause) { if (!controller.signal.aborted) setHistoryError(aiError(cause)); }
    finally { if (!controller.signal.aborted) setHistoryLoading(false); }
  }
  async function openConversation(id: string) {
    if (flight.current) return;
    dictation.cancel();
    const controller = new AbortController(); flight.current = controller;
    const version = ++revision.current; setLoading(true); setPanel(null); setError(null);
    try {
      const conversation = aiData(await aiService.conversation(id, controller.signal));
      if (version !== revision.current) return;
      setConversationId(conversation.id); setMessages(conversation.messages); setDraft('');
    } catch (cause) { if (!controller.signal.aborted && version === revision.current) setError(aiError(cause)); }
    finally { if (version === revision.current) { setLoading(false); flight.current = null; } }
  }
  function removeConversation(item: AiConversationSummary) {
    Alert.alert('Xóa hội thoại?', `Xóa “${item.title}” khỏi lịch sử trên cả web và mobile.`, [{ text: 'Hủy', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: () => {
      void aiService.remove(item.id).then(result => {
        if (!result.success) throw new Error(result.error?.message || 'Không thể xóa hội thoại.');
        setHistory(current => current.filter(row => row.id !== item.id));
        if (conversationId === item.id) { setConversationId(undefined); setMessages([]); }
      }).catch(cause => setHistoryError(aiError(cause)));
    } }]);
  }
  async function send() {
    const message = draft.trim();
    if (!message || flight.current || loading || !providers) return;
    dictation.cancel();
    const controller = new AbortController(); flight.current = controller; const version = ++revision.current;
    setBusy(true); setError(null); setDraft('');
    setMessages(current => [...current, { id: `local-${version}`, role: 'user', content: message, createdAt: new Date().toISOString(), sources: [], artifacts: [], links: [], charts: [] }]);
    try {
      let id = conversationId;
      if (!id) { id = aiData(await aiService.create(message, controller.signal)).id; if (version !== revision.current) return; setConversationId(id); }
      const answer = aiData(await aiService.send(message, id, provider, controller.signal));
      if (version !== revision.current) return;
      setMessages(current => [...current, { ...answer, id: answer.requestId, role: 'assistant', createdAt: new Date().toISOString() }]);
    } catch (cause) { if (!controller.signal.aborted && version === revision.current) setError(aiError(cause)); }
    finally { if (version === revision.current) { setBusy(false); flight.current = null; } }
  }
  function newConversation() {
    if (busy || loading) return;
    dictation.cancel();
    setConversationId(undefined); setMessages([]); setError(null); setDraft(''); setPanel(null);
  }
  const currentProvider = providers?.providers.find(item => item.provider === provider);
  return <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={[styles.safe, { backgroundColor: theme.background }]}>
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.icon} onPress={() => { flight.current?.abort(); router.back(); }}><Ionicons name="arrow-back" size={21} color={theme.text} /></Pressable>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Trợ lý AI</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Lịch sử hội thoại AI" disabled={busy || loading} style={styles.icon} onPress={() => void loadHistory()}><Ionicons name="time-outline" size={22} color={busy || loading ? theme.textSecondary : BrandColors.primary} /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Hội thoại mới" disabled={busy || loading} style={styles.icon} onPress={newConversation}><Ionicons name="add-outline" size={25} color={busy || loading ? theme.textSecondary : BrandColors.primary} /></Pressable>
    </View>
    <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {providers && <Pressable accessibilityRole="button" accessibilityLabel="Chọn model AI" disabled={busy || loading} onPress={() => setPanel('providers')} style={[styles.provider, { borderBottomColor: theme.attendanceBorder }]}><Ionicons name={currentProvider?.kind === 'local' ? 'hardware-chip-outline' : 'cloud-outline'} size={16} color={BrandColors.primary} /><Text style={[styles.providerText, { color: theme.textSecondary }]}>{currentProvider?.shortName ?? 'Model mặc định'}</Text><Ionicons name="chevron-down" size={14} color={theme.textSecondary} /></Pressable>}
      {loading ? <View style={styles.loading}><ChatStatus message="Đang tải Trợ lý AI…" loading /></View> : messages.length === 0 ? <View style={[styles.empty, { backgroundColor: theme.attendanceSurface }]}>
        <Ionicons name="sparkles-outline" size={35} color={BrandColors.primary} />
        <Text style={[styles.emptyTitle, { color: theme.text }]}>Tôi có thể giúp gì cho bạn?</Text>
        <Text style={[styles.emptyText, styles.emptyDescription, { color: theme.textSecondary }]}>Tra cứu dữ liệu công việc, hỏi quy trình nội bộ hoặc yêu cầu xuất tệp theo quyền tài khoản.</Text>
      </View> : <FlatList
        data={[...messages].reverse()} inverted keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" style={{ backgroundColor: theme.attendanceSurface }} contentContainerStyle={styles.messages}
        renderItem={({ item }) => <AiMessageCard message={item} />}
      />}
      {error && <View style={[styles.feedback, { backgroundColor: theme.dangerSurface }]}><Text accessibilityRole="alert" style={[styles.error, { color: theme.error }]}>{error}</Text>{!providers && !loading && <Pressable accessibilityRole="button" onPress={() => { setLoading(true); setError(null); const controller = new AbortController(); void setup(controller.signal); }}><Text style={styles.link}>Thử lại</Text></Pressable>}</View>}
      {busy && <View style={styles.processing}><ActivityIndicator color={BrandColors.primary} size="small" /><Text style={[styles.emptyText, { color: theme.textSecondary }]}>AI đang xử lý yêu cầu…</Text></View>}
      <View style={[styles.composer, { borderTopColor: theme.border }]}>
        <TextInput accessibilityLabel="Câu hỏi cho Trợ lý AI" multiline maxLength={2000} editable={!busy && !loading && !!providers} value={draft} onChangeText={dictation.changeText} placeholder="Nhập câu hỏi…" placeholderTextColor={theme.textSecondary} style={[styles.input, { color: theme.text, borderColor: theme.border }]} />
        <VoiceInputButton dictation={dictation} disabled={busy || loading || !providers} />
        <Pressable accessibilityRole="button" accessibilityLabel={busy ? 'Dừng yêu cầu AI' : 'Gửi câu hỏi'} disabled={!busy && (loading || !providers || !draft.trim())} onPress={busy ? stop : () => void send()} style={({ pressed }) => [styles.send, { backgroundColor: busy ? theme.error : pressed ? BrandColors.primaryPressed : BrandColors.primary, opacity: !busy && (loading || !providers || !draft.trim()) ? 0.45 : 1 }]}><Ionicons name={busy ? 'stop-outline' : 'send-outline'} size={21} color={BrandColors.onPrimary} /></Pressable>
      </View>
    </KeyboardAvoidingView>
    <Modal visible={panel !== null} transparent animationType="slide" onRequestClose={() => setPanel(null)}>
      <View style={[styles.overlay, { backgroundColor: theme.modalBackdrop }]}><Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.backdrop} onPress={() => setPanel(null)} />
        <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: theme.background }]}><View style={[styles.sheetHeader, { borderBottomColor: theme.border }]}><Text style={[styles.emptyTitle, { color: theme.text }]}>{panel === 'history' ? 'Lịch sử hội thoại' : 'Chọn model AI'}</Text><Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={() => setPanel(null)} style={styles.icon}><Ionicons name="close" size={23} color={theme.textSecondary} /></Pressable></View>
          {panel === 'providers' ? <ScrollView>{providers?.providers.map(item => <Pressable key={item.provider} accessibilityRole="button" onPress={() => { setProvider(item.provider); setPanel(null); }} style={[styles.choice, { borderBottomColor: theme.attendanceBorder }]}><View style={styles.grow}><Text style={[styles.choiceTitle, { color: theme.text }]}>{item.shortName}</Text><Text style={[styles.emptyText, { color: theme.textSecondary }]}>{item.recommendation}</Text></View>{provider === item.provider && <Ionicons name="checkmark-circle" size={21} color={BrandColors.primary} />}</Pressable>)}</ScrollView> : <>
            {historyError && <Text style={[styles.feedback, { color: theme.error }]}>{historyError}</Text>}
            {historyLoading ? <ChatStatus message="Đang tải lịch sử…" loading /> : <FlatList data={history} keyExtractor={item => item.id} ListEmptyComponent={<ChatStatus message="Chưa có hội thoại nào." retry={historyError ? () => void loadHistory() : undefined} />}
              renderItem={({ item }) => <View style={[styles.choice, { borderBottomColor: theme.attendanceBorder }]}><Pressable accessibilityRole="button" style={styles.grow} onPress={() => void openConversation(item.id)}><Text style={[styles.choiceTitle, { color: theme.text }]} numberOfLines={2}>{item.title}</Text><Text numberOfLines={1} style={[styles.emptyText, { color: theme.textSecondary }]}>{item.lastMessage || 'Hội thoại mới'}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`Xóa ${item.title}`} onPress={() => removeConversation(item)} style={styles.icon}><Ionicons name="trash-outline" size={19} color={theme.error} /></Pressable></View>} />}
          </>}
        </SafeAreaView>
      </View>
    </Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, grow: { flex: 1 }, loading: { flex: 1, justifyContent: 'center' }, header: { flexDirection: 'row', alignItems: 'center', minHeight: ScreenLayout.headerHeight, paddingHorizontal: 6, borderBottomWidth: 1, gap: 4 },
  title: { ...TextStyles.screenTitle, flex: 1 }, icon: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  provider: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, padding: 10, borderBottomWidth: 1 }, providerText: { fontSize: 12, fontWeight: '600' },
  messages: { padding: ScreenLayout.padding, flexGrow: 1 }, empty: { flex: 1, justifyContent: 'center', padding: ScreenLayout.padding, alignItems: 'center', gap: 12 }, emptyDescription: { textAlign: 'center', maxWidth: 360 }, emptyTitle: { fontSize: 17, fontWeight: '700' }, emptyText: { fontSize: 13, lineHeight: 20 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', padding: ScreenLayout.padding, gap: 10, borderTopWidth: 1 }, input: { flex: 1, minHeight: 44, maxHeight: 128, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 }, send: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  processing: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: ScreenLayout.padding, paddingVertical: 8 }, feedback: { padding: 12, gap: 6 }, error: { fontSize: 13, lineHeight: 20 }, link: { color: BrandColors.primary, fontWeight: '600' },
  overlay: { flex: 1, justifyContent: 'flex-end' }, backdrop: { ...StyleSheet.absoluteFill }, sheet: { maxHeight: '80%', minHeight: 260, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' }, sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, borderBottomWidth: 1 }, choice: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderBottomWidth: 1 }, choiceTitle: { fontSize: 14, fontWeight: '600', marginBottom: 4 },
});
