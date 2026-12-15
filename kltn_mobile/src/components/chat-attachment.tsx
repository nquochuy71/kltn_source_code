import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { FontAwesome6, Ionicons } from '@expo/vector-icons';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { chatFileExtension, chatFileName, chatFileSize } from '@/utils/chat';
import type { ChatMessage } from '@/utils/types';

type Attachment = ChatMessage['attachments'][number];
type Props = { file: Attachment; busy: boolean; disabled: boolean; onOpen: () => void; onDownload: () => void };

export function ChatAttachment({ file, busy, disabled, onOpen, onDownload }: Props) {
  const theme = useTheme();
  const name = chatFileName(file.originalName);
  const extension = chatFileExtension(name);
  const icon = extension === 'pdf' ? 'file-pdf' : ['doc', 'docx'].includes(extension) ? 'file-word' :
    ['xls', 'xlsx'].includes(extension) ? 'file-excel' : extension === 'csv' ? 'file-csv' :
      ['ppt', 'pptx'].includes(extension) ? 'file-powerpoint' :
        ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(extension) ? 'file-image' : 'file-lines';
  const color = icon === 'file-pdf' ? theme.error : icon === 'file-word' ? theme.primary :
    ['file-excel', 'file-csv'].includes(icon) ? theme.fileSpreadsheet : icon === 'file-powerpoint' ? theme.warning :
      icon === 'file-image' ? theme.remote : theme.textSecondary;
  return <View testID={`chat-attachment-${file.id}`} style={[styles.card, { borderColor: theme.border, backgroundColor: theme.background }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Mở tệp ${name}`} disabled={disabled} onPress={onOpen}
      style={({ pressed }) => [styles.main, pressed && { backgroundColor: theme.backgroundElement }]}>
      <View style={[styles.icon, { backgroundColor: theme.backgroundElement }]}>
        <FontAwesome6 name={icon} size={20} color={color} accessible={false} />
      </View>
      <View style={styles.details}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.name, { color: theme.text }]}>{name}</Text>
        <Text numberOfLines={1} style={[styles.meta, { color: theme.textSecondary }]}>{extension.toUpperCase() || 'TỆP'} · {chatFileSize(file.size)}</Text>
      </View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={`Tải xuống ${name}`} accessibilityState={{ disabled, busy }}
      disabled={disabled} onPress={onDownload} style={({ pressed }) => [styles.download, { borderLeftColor: theme.border },
        pressed && { backgroundColor: theme.backgroundElement }]}>
      {busy ? <ActivityIndicator size="small" color={theme.textSecondary} /> :
        <Ionicons name="download-outline" size={18} color={theme.textSecondary} accessible={false} />}
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  card: { width: '100%', minWidth: 0, flexDirection: 'row', borderWidth: 1, borderRadius: Spacing.two, overflow: 'hidden' },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Spacing.two,
    paddingHorizontal: Spacing.two, paddingVertical: Spacing.two + Spacing.half },
  icon: { width: 36, height: 36, flexShrink: 0, borderRadius: Spacing.two, alignItems: 'center', justifyContent: 'center' },
  details: { flex: 1, minWidth: 0, gap: Spacing.half },
  name: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
  meta: { fontSize: 11, lineHeight: 16 },
  download: { width: 44, flexShrink: 0, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderLeftWidth: StyleSheet.hairlineWidth },
});
