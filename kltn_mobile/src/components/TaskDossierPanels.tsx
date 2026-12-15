import { useCallback, useRef, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { isAxiosError } from 'axios';
import { ChatAvatar } from './chat-ui';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Linking from 'expo-linking';
import { useFocusEffect } from 'expo-router';
import { LeadButton, LeadCard, LeadInput, openContact } from './lead-ui';
import { useTheme } from '@/hooks/use-theme';
import { taskDossierService as service } from '@/services/task-dossier.service';
import { downloadChatAttachment, openChatAttachment } from '@/services/chat-files';
import { profileErrorMessage } from '@/utils/profile';
import type { ChatAttachmentData, TaskCommentItem, TaskDetail, TaskDossier, TaskQcSnapshot } from '@/utils/types';

type Panel = 'files' | 'comments' | 'activity';
type Composer = 'link' | 'submit' | 'handover';
type Asset = { uri: string; name: string; mimeType?: string | null; file?: File | null; size?: number };
export function TaskDossierPanels({ task, openQc, onChanged }: { task: TaskDetail; openQc: boolean; onChanged: () => Promise<void> }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const [panel, setPanel] = useState<Panel>('files');
  const [dossier, setDossier] = useState<TaskDossier>();
  const [comments, setComments] = useState<TaskCommentItem[]>([]);
  const [qc, setQc] = useState<TaskQcSnapshot>();
  const [reviewNote, setReviewNote] = useState('');
  const [comment, setComment] = useState('');
  const [composer, setComposer] = useState<Composer>();
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [asset, setAsset] = useState<Asset>();
  const [preview, setPreview] = useState<ChatAttachmentData>();
  const [zoom, setZoom] = useState(1);
  const [options, setOptions] = useState<Awaited<ReturnType<typeof service.candidates>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const refresh = useCallback(async () => {
    const [files, messages] = await Promise.all([service.dossier(task.id), service.comments(task.id)]);
    setDossier(files); setComments(messages);
  }, [task.id]);
  useFocusEffect(useCallback(() => {
    void refresh().catch(cause => setError(profileErrorMessage(cause, 'Không thể tải hồ sơ.')));
  }, [refresh]));
  useFocusEffect(useCallback(() => {
    if (!openQc || !task.canApproveQc) return;
    let active = true;
    void service.snapshot(task.id).then(value => { if (active) setQc(value); })
      .catch(cause => { if (active) setError(profileErrorMessage(cause, 'Không thể tải lượt nộp QC.')); });
    return () => { active = false; };
  }, [openQc, task.canApproveQc, task.id]));
  const run = async (action: () => Promise<unknown>, reload = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError('');
    try {
      await action();
      if (reload) await Promise.all([refresh(), onChanged()]);
    } catch (cause) {
      const message = profileErrorMessage(cause, 'Chưa xác minh được kết quả. Vui lòng tải lại.');
      if (reload) await Promise.allSettled([refresh(), onChanged()]);
      setError(message);
      if (isAxiosError(cause) && cause.response?.status === 409) {
        if (qc) setQc(await service.snapshot(task.id).catch(() => undefined));
        if (options) setOptions(await service.candidates(task.id).catch(() => undefined));
      }
      if (qc || options) Alert.alert('Không thể cập nhật', message);
    } finally { inFlight.current = false; setBusy(false); }
  };
  const pickImage = (camera: boolean) => run(async () => {
    if (camera) {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Cần quyền camera', 'Bạn có thể cấp quyền trong Cài đặt hoặc chọn tệp có sẵn.', [
          { text: 'Đóng', style: 'cancel' }, { text: 'Mở Cài đặt', onPress: () => void Linking.openSettings().catch(() => undefined) },
        ]);
        return;
      }
    }
    const settings = { mediaTypes: ['images'] as ImagePicker.MediaType[], quality: 0.7, exif: false };
    const result = camera ? await ImagePicker.launchCameraAsync(settings) : await ImagePicker.launchImageLibraryAsync(settings);
    if (result.canceled) return;
    const picked = result.assets[0];
    setAsset({ uri: picked.uri, name: picked.fileName ?? (picked.mimeType === 'image/png' ? 'Chung-tu.png' : 'Chung-tu.jpg'),
      mimeType: picked.mimeType, file: picked.file, size: picked.fileSize });
  });
  const showFile = (id: string, name: string, save = false) => run(async () => {
    const file = await service.file(task.id, id, name);
    if (save) { if (await downloadChatAttachment(file)) Alert.alert('Đã lưu tệp'); }
    else if (/^image\/(jpeg|png|gif|webp)$/i.test(file.contentType)) { setZoom(1); setPreview(file); }
    else await openChatAttachment(file);
  });
  const start = (action: Composer) => {
    setSelected([]); setTitle(''); setNote(''); setUrl(''); setComposer(action); setPanel('files');
  };
  const saveSelection = () => run(async () => {
    if (composer === 'submit') await service.submit(task.id, selected, note.trim() || undefined);
    else await service.document(task.id, { action: 'handover', ids: selected, recipient: title.trim() || undefined, note: note.trim() || undefined });
    setComposer(undefined);
  }, true);
  const actions = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 };
  const text = { color: theme.text };
  const muted = { color: theme.textSecondary };
  const editable = dossier?.canManage && (!task.isLocked || !task.parentTaskId) && !['REVIEW', 'SUBMITTED', 'DELIVERED'].includes(task.status);
  return <>
    <View style={actions}>
      {task.canSubmitQc && <LeadButton primary icon="send-outline" label="Nộp hồ sơ QC" disabled={busy} onPress={() => start('submit')} />}
      {task.canApproveQc && <LeadButton primary icon="eye-outline" label="Kiểm tra hồ sơ QC" disabled={busy}
        onPress={() => void run(async () => { setReviewNote(''); setQc(await service.snapshot(task.id)); })} />}
      {task.canReassign && <LeadButton icon="people-outline" label="Đổi người thực hiện" disabled={busy}
        onPress={() => void run(async () => setOptions(await service.candidates(task.id)))} />}
    </View>
    {!!error && <Text accessibilityRole="alert" style={{ color: theme.error }}>{error}</Text>}
    <View style={[styles.tabs, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
      {([['files', 'Hồ sơ'], ['comments', 'Trao đổi'], ['activity', 'Lịch sử']] as const).map(([key, label]) =>
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: panel === key }} onPress={() => setPanel(key)}
          style={[styles.tab, panel === key && { backgroundColor: theme.brandSurface }]}>
          <Text style={[styles.tabText, { color: panel === key ? theme.text : theme.textSecondary }]}>{label}</Text>
        </Pressable>)}
    </View>
    {panel === 'files' && <LeadCard title="Hồ sơ và sản phẩm" icon="folder-open-outline">
      {!dossier && <LeadButton label="Tải hồ sơ" disabled={busy} onPress={() => void run(refresh)} />}
      {dossier && !dossier.items.length && <Text style={muted}>Chưa có tài liệu.</Text>}
      {dossier?.items.map(item => <View key={item.id} style={{ gap: 6, borderBottomWidth: 1, borderColor: theme.attendanceBorder, paddingBottom: 8 }}>
        <Text style={text}>{item.title}</Text>
        {item.isLocked && <Text style={muted}>Đã khóa theo hồ sơ</Text>}
        <View style={actions}>
          {composer && composer !== 'link' && <LeadButton label={selected.includes(item.id) ? 'Đã chọn' : 'Chọn'} selected={selected.includes(item.id)}
            disabled={busy} onPress={() => setSelected(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id])} />}
          {item.attachmentId ? <>
            <LeadButton icon="eye-outline" label="Mở" disabled={busy} onPress={() => void showFile(item.attachmentId!, item.originalName ?? item.title)} />
            <LeadButton icon="download-outline" label="Tải" disabled={busy} onPress={() => void showFile(item.attachmentId!, item.originalName ?? item.title, true)} />
          </> : item.url && /^https?:\/\//i.test(item.url) && <LeadButton label="Mở liên kết" disabled={busy} onPress={() => void openContact(item.url!)} />}
          {editable && !item.isLocked && <LeadButton icon="trash-outline" label="Xóa" disabled={busy} onPress={() => Alert.alert('Xóa tài liệu?', item.title, [
            { text: 'Hủy', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: () => void run(() => service.remove(task.id, item.id), true) },
          ])} />}
        </View>
      </View>)}
      {editable && <View style={actions}>
        {Platform.OS !== 'web' && <LeadButton icon="camera-outline" label="Chụp ảnh" disabled={busy} onPress={() => void pickImage(true)} />}
        <LeadButton icon="image-outline" label="Chọn ảnh" disabled={busy} onPress={() => void pickImage(false)} />
        <LeadButton icon="document-attach-outline" label="Chọn tệp" disabled={busy} onPress={() => void run(async () => {
          const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
          if (!result.canceled) setAsset(result.assets[0]);
        })} />
        <LeadButton icon="link-outline" label="Thêm liên kết" disabled={busy} onPress={() => start('link')} />
      </View>}
      {asset && <LeadCard title="Kiểm tra trước khi tải">
        <Text style={text}>{asset.name}</Text>
        {asset.mimeType?.startsWith('image/') && <Image source={{ uri: asset.uri }} cachePolicy="none" contentFit="contain" style={{ height: 200 }} />}
        <View style={actions}><LeadButton label="Hủy" disabled={busy} onPress={() => setAsset(undefined)} />
          <LeadButton label="Tải lên" primary disabled={busy} onPress={() => void run(async () => {
            if (dossier && (asset.size ?? 0) > dossier.maxBytes) throw new Error('Tệp vượt giới hạn tải lên.');
            await service.upload(task.id, asset); setAsset(undefined);
          }, true)} /></View>
      </LeadCard>}
      {composer === 'link' && <>
        <LeadInput label="Tên tài liệu" value={title} onChangeText={setTitle} maxLength={200} />
        <LeadInput label="Liên kết" value={url} onChangeText={setUrl} keyboardType="url" autoCapitalize="none" />
        <LeadButton label="Lưu liên kết" primary disabled={busy || !title.trim() || !/^https?:\/\//i.test(url.trim())}
          onPress={() => void run(async () => { await service.document(task.id, { action: 'link', title: title.trim(), url: url.trim() }); setComposer(undefined); }, true)} />
      </>}
      {dossier?.canSubmit && !composer && <LeadButton primary icon="checkmark-done-outline" label="Ghi nhận bàn giao" disabled={busy || !dossier.items.length} onPress={() => start('handover')} />}
      {task.isParentJob && task.customer && dossier?.canManage && !dossier.canSubmit && !dossier.history.some(item => !item.invalidatedAt) &&
        <Text style={muted}>Hoàn thành các bước và checklist bắt buộc của kỳ để bàn giao khách hàng.</Text>}
      {composer && composer !== 'link' && <>
        <Text style={muted}>Chọn tài liệu ở trên · {selected.length} đã chọn</Text>
        {composer === 'handover' && <LeadInput label="Người nhận" value={title} onChangeText={setTitle} maxLength={250} />}
        <LeadInput label={composer === 'handover' ? 'Ghi chú bàn giao' : 'Ghi chú nộp QC'} value={note} onChangeText={setNote} multiline maxLength={2000} />
        <LeadButton primary label={composer === 'handover' ? 'Xác nhận bàn giao' : 'Gửi hồ sơ QC'} disabled={busy || !selected.length} onPress={() => void saveSelection()} />
      </>}
      {composer && <LeadButton label="Hủy" disabled={busy} onPress={() => setComposer(undefined)} />}
      {dossier?.history.map(record => <Text key={record.id} style={muted}>
        {record.invalidatedAt ? 'Cần bàn giao lại' : 'Đã bàn giao'} · {record.by} · {new Date(record.at).toLocaleString('vi-VN')}{record.recipient ? ` · ${record.recipient}` : ''}{record.note ? `\n${record.note}` : ''}
      </Text>)}
    </LeadCard>}
    {panel === 'comments' && <LeadCard title="Trao đổi nội bộ" icon="chatbubble-ellipses-outline">
      {!comments.length && <Text style={muted}>Chưa có trao đổi.</Text>}
      {comments.map(item => <View key={item.id} style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ChatAvatar name={item.user?.name ?? 'Nhân sự'} />
          <Text style={[muted, { flex: 1 }]}>{item.user?.name ?? 'Nhân sự'} · {new Date(item.createdAt).toLocaleString('vi-VN')}</Text>
        </View>
        <Text style={text}>{item.body}</Text>
      </View>)}
      {task.canComment && <><LeadInput label="Bình luận" value={comment} onChangeText={setComment} multiline maxLength={4000} />
        <LeadButton label="Gửi bình luận" primary disabled={busy || !comment.trim()} onPress={() => void run(async () => {
          await service.comment(task.id, comment.trim()); setComment('');
        }, true)} /></>}
    </LeadCard>}
    {panel === 'activity' && <LeadCard title="Lịch sử thao tác" icon="time-outline">
      {!task.activity?.length && <Text style={muted}>Chưa có lịch sử thao tác.</Text>}
      {task.activity?.map(item => <View key={item.id} style={{ gap: 4 }}>
        <Text style={text}>{item.title}</Text>
        <Text style={muted}>{item.actorName} · {new Date(item.createdAt).toLocaleString('vi-VN')}</Text>
        {item.detail && <Text style={text}>{item.detail}</Text>}
        {item.files?.map(file => file.attachmentId
          ? <LeadButton key={file.id} label={file.title} disabled={busy} onPress={() => void showFile(file.attachmentId!, file.title)} />
          : file.url && /^https?:\/\//i.test(file.url) ? <LeadButton key={file.id} label={file.title} onPress={() => void openContact(file.url!)} /> : null)}
      </View>)}
    </LeadCard>}
    {(qc || options || preview) && <Modal visible onRequestClose={() => {
      if (preview) setPreview(undefined);
      else if (!busy) { setQc(undefined); setOptions(undefined); }
    }}>
      {preview ? <View style={{ flex: 1, padding: 16, paddingTop: 52, gap: 10, backgroundColor: theme.background }}>
        <LeadButton label="Đóng ảnh" onPress={() => setPreview(undefined)} />
        <Text style={text}>{preview.name}</Text>
        <View style={actions}>
          <LeadButton icon="remove-outline" label="Thu nhỏ" disabled={zoom === 1} onPress={() => setZoom(value => value - 1)} />
          <LeadButton icon="add-outline" label="Phóng to" disabled={zoom === 4} onPress={() => setZoom(value => value + 1)} />
        </View>
        <ScrollView nestedScrollEnabled>
          <ScrollView horizontal nestedScrollEnabled>
            <Image source={{ uri: `data:${preview.contentType};base64,${preview.base64}` }} cachePolicy="none" contentFit="contain"
              style={{ width: (width - 32) * zoom, height: 420 * zoom }} />
          </ScrollView>
        </ScrollView>
      </View> : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingTop: 52, gap: 12, flexGrow: 1, backgroundColor: theme.attendanceSurface }}>
        <LeadButton label="Đóng" disabled={busy} onPress={() => { setQc(undefined); setOptions(undefined); }} />
        {qc && <LeadCard accent title="Lượt nộp kiểm duyệt" icon="shield-checkmark-outline">
          <Text style={text}>{qc.submittedBy} · {new Date(qc.submittedAt).toLocaleString('vi-VN')}</Text>
          {qc.note && <Text style={text}>{qc.note}</Text>}
          {!qc.valid && <Text style={{ color: theme.error }}>Hồ sơ có tài liệu thiếu hoặc không hợp lệ. Bạn có thể yêu cầu làm lại.</Text>}
          {qc.items.map(item => !item.valid ? <Text key={item.id} style={{ color: theme.error }}>{item.title} · Không mở được</Text>
            : item.attachment ? <LeadButton key={item.id} label={item.title} disabled={busy}
            onPress={() => void showFile(item.attachment!.id, item.attachment!.originalName)} /> : item.url && /^https?:\/\//i.test(item.url)
            ? <LeadButton key={item.id} label={item.title} onPress={() => void openContact(item.url!)} /> : <Text key={item.id} style={muted}>{item.title} · Tệp thiếu</Text>)}
          <LeadInput label="Lý do yêu cầu làm lại" value={reviewNote} onChangeText={setReviewNote} multiline maxLength={2000} />
          <View style={actions}>
            <LeadButton primary label="Duyệt QC" disabled={busy || !qc.valid} onPress={() => void run(async () => {
              await service.decide(task.id, 'approve', qc.submissionId); setQc(undefined);
            }, true)} />
            <LeadButton label="Yêu cầu làm lại" disabled={busy || !reviewNote.trim()} onPress={() => void run(async () => {
              await service.decide(task.id, 'revert', qc.submissionId, reviewNote.trim()); setQc(undefined);
            }, true)} />
          </View>
        </LeadCard>}
        {options && <LeadCard title="Người thực hiện" icon="people-outline">
          {!options.users.length && <Text style={muted}>Chưa có người đủ điều kiện phân công.</Text>}
          {options.users.map(user => <LeadButton key={user.id} label={user.name} selected={options.executorId === user.id}
            disabled={busy || options.executorId === user.id} onPress={() => void run(async () => {
              await service.reassign(task.id, user.id, options.executorId); setOptions(undefined);
            }, true)} />)}
        </LeadCard>}
      </ScrollView>}
    </Modal>}
  </>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', borderWidth: 1, borderRadius: 14, padding: 4, gap: 4 },
  tab: { flex: 1, minHeight: 44, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  tabText: { fontSize: 13, fontWeight: '700', textAlign: 'center' },
});
