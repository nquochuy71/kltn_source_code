import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/hooks/use-theme';
import { leaveService } from '@/services/leave.service';
import { downloadChatAttachment } from '@/services/chat-files';
import { BrandColors } from '@/constants/theme';
import { chatFileName, chatFileSize } from '@/utils/chat';
import { leaveData, leaveError } from '@/utils/leave';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { LeaveAttachment as Attachment } from '@/utils/types';

export function LeaveAttachment({ file, onRemove, disabled }: { file: Attachment; onRemove?: () => void; disabled?: boolean }) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const active = useRef(false), pending = useRef(false);
  useFocusEffect(useCallback(() => { active.current = true; return () => { active.current = false; }; }, []));
  const download = async () => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setMessage(''); const version = getAuthSessionVersion();
    try {
      const data = leaveData(await leaveService.download(file.id));
      if (!active.current || version !== getAuthSessionVersion()) return;
      const saved = await downloadChatAttachment(data);
      if (active.current && version === getAuthSessionVersion() && saved) setMessage('Đã lưu tệp.');
    } catch (error) { if (active.current && version === getAuthSessionVersion()) setMessage(leaveError(error)); }
    finally { pending.current = false; if (active.current) setBusy(false); }
  };
  const extension = file.originalName.split('.').pop()?.toUpperCase() || 'TỆP';
  return <View style={styles.group}>
    <View style={[styles.row, { borderColor: theme.border }]}>
      <View style={[styles.fileIcon, { backgroundColor: theme.brandSurface }]}><Ionicons name={file.contentType.startsWith('image/') ? 'image-outline' : 'document-text-outline'} size={21} color={BrandColors.primary} /></View>
      <View style={styles.text}><Text numberOfLines={1} style={[styles.name, { color: theme.text }]}>{chatFileName(file.originalName)}</Text>
        <Text style={[styles.detail, { color: theme.textSecondary }]}>{extension} · {chatFileSize(file.size)}</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Tải xuống ${chatFileName(file.originalName)}`} disabled={busy || disabled} onPress={() => { void download(); }} style={[styles.action, { borderColor: theme.border }]}>
        {busy ? <ActivityIndicator size="small" color={BrandColors.primary} /> : <Ionicons name="download-outline" size={19} color={theme.textSecondary} />}
      </Pressable>
      {onRemove ? <Pressable accessibilityRole="button" accessibilityLabel={`Xóa ${chatFileName(file.originalName)}`} disabled={disabled || busy} onPress={onRemove} style={styles.action}><Ionicons name="close" size={19} color={theme.error} /></Pressable> : null}
    </View>
    {message ? <Text accessibilityLiveRegion="polite" style={[styles.detail, { color: theme.textSecondary }]}>{message}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: 4 }, row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8, overflow: 'hidden', minHeight: 54 },
  fileIcon: { width: 34, height: 34, borderRadius: 7, marginLeft: 8, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 3, padding: 8 }, name: { fontSize: 12, lineHeight: 17, fontWeight: '600' }, detail: { fontSize: 11, lineHeight: 16 },
  action: { minWidth: 44, alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center', borderLeftWidth: 1 },
});
