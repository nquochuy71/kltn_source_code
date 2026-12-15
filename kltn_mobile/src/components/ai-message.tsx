import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BrandColors, ScreenLayout } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { aiService } from '@/services/ai.service';
import { downloadChatAttachment, openChatAttachment } from '@/services/chat-files';
import { aiData, aiDestination, aiError } from '@/utils/ai';
import type { AiArtifact, AiMessage } from '@/utils/types';

function InlineText({ text }: { text: string }) {
  const theme = useTheme();
  return <Text selectable style={[styles.text, { color: theme.text }]}>{text.split(/(\[[^\]\n]+\]\([^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    const href = link && aiDestination(link[2]);
    if (link) return <Text key={index} accessibilityRole={href ? 'link' : undefined} onPress={href ? () => router.push(href) : undefined} style={href ? styles.link : undefined}>{link[1]}</Text>;
    if (part.startsWith('**') && part.endsWith('**')) return <Text key={index} style={styles.bold}>{part.slice(2, -2)}</Text>;
    if (part.startsWith('`') && part.endsWith('`')) return <Text key={index} style={{ backgroundColor: theme.backgroundElement }}>{part.slice(1, -1)}</Text>;
    return part;
  })}</Text>;
}

function AiText({ content }: { content: string }) {
  const theme = useTheme();
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.includes('|') && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1] ?? '')) {
      const cells = (value: string) => value.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
      const headers = cells(line), rows: string[][] = []; index++;
      while (index + 1 < lines.length && lines[index + 1].includes('|')) rows.push(cells(lines[++index]));
      blocks.push(<ScrollView key={index} horizontal style={[styles.table, { borderColor: theme.border }]}><View>
        <View style={[styles.tableRow, { backgroundColor: theme.backgroundElement }]}>{headers.map((header, i) => <View key={i} style={styles.cell}><InlineText text={`**${header}**`} /></View>)}</View>
        {rows.map((row, r) => <View key={r} style={[styles.tableRow, { borderTopColor: theme.border, borderTopWidth: 1 }]}>{headers.map((_, c) => <View key={c} style={styles.cell}><InlineText text={row[c] ?? ''} /></View>)}</View>)}
      </View></ScrollView>);
    } else if (line.trim() && !/^\s*```/.test(line)) {
      blocks.push(<View key={index} style={styles.line}><InlineText text={line.replace(/^#{1,6}\s+(.+)$/, '**$1**').replace(/^\s*[-*]\s+/, '• ')} /></View>);
    }
  }
  return <>{blocks}</>;
}

function AiFile({ artifact }: { artifact: AiArtifact }) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  async function open(save: boolean) {
    if (busy) return;
    setBusy(true);
    try { const file = aiData(await aiService.file(artifact.id)); if (save) await downloadChatAttachment(file); else await openChatAttachment(file); }
    catch (error) { Alert.alert('Không thể mở tệp', aiError(error)); }
    finally { setBusy(false); }
  }
  return <View style={[styles.file, { borderColor: theme.border }]}>
    <Ionicons name="document-text-outline" size={24} color={BrandColors.primary} />
    <Pressable accessibilityRole="button" accessibilityLabel={`Mở ${artifact.name}`} disabled={busy} onPress={() => void open(false)} style={styles.grow}>
      <Text numberOfLines={2} style={[styles.fileName, { color: theme.text }]}>{artifact.name}</Text><Text style={[styles.caption, { color: theme.textSecondary }]}>{artifact.format.toUpperCase()} · {(artifact.size / 1024).toFixed(1)} KB</Text>
    </Pressable>
    {busy ? <ActivityIndicator color={BrandColors.primary} /> : <Pressable accessibilityRole="button" accessibilityLabel={`Lưu ${artifact.name}`} style={styles.icon} onPress={() => void open(true)}><Ionicons name="download-outline" size={21} color={theme.textSecondary} /></Pressable>}
  </View>;
}

export function AiMessageCard({ message }: { message: AiMessage }) {
  const theme = useTheme();
  const user = message.role === 'user';
  return <View style={[styles.message, user ? styles.user : styles.assistant, { backgroundColor: user ? theme.brandSurface : theme.background, borderColor: theme.attendanceBorder }]}>
    {user ? <Text selectable style={[styles.text, { color: theme.text }]}>{message.content}</Text> : <AiText content={message.content} />}
    {message.charts?.map((chart, c) => {
      const maximum = Math.max(...chart.points.map(point => Math.abs(point.value)), 1);
      return <View key={c} style={[styles.chart, { borderColor: theme.border }]}><Text style={[styles.fileName, { color: theme.text }]}>{chart.title}</Text>{chart.points.map((point, index) => <View key={index} style={styles.chartPoint}><Text numberOfLines={2} style={[styles.caption, { color: theme.textSecondary }]}>{point.label} · {point.value.toLocaleString('vi-VN')}</Text><View style={[styles.track, { backgroundColor: theme.backgroundElement }]}><View style={[styles.bar, { width: `${Math.abs(point.value) / maximum * 100}%`, backgroundColor: point.value < 0 ? theme.error : BrandColors.primary }]} /></View></View>)}</View>;
    })}
    {message.artifacts?.map(artifact => <AiFile key={artifact.id} artifact={artifact} />)}
    {message.links?.map((link, index) => { const href = aiDestination(link.href); return href ? <Pressable key={index} accessibilityRole="link" onPress={() => router.push(href)} style={[styles.record, { borderColor: theme.border }]}><Ionicons name="open-outline" size={15} color={BrandColors.primary} /><Text numberOfLines={2} style={[styles.link, styles.grow]}>{link.label}</Text></Pressable> : null; })}
    {message.sources?.length > 0 && <View style={[styles.sources, { borderTopColor: theme.border }]}><Text style={[styles.caption, { color: theme.textSecondary }]}>Nguồn: {message.sources.map(source => `${source.title}${source.pageNumber ? ` · trang ${source.pageNumber}` : ''}`).join('; ')}</Text></View>}
  </View>;
}

const styles = StyleSheet.create({
  message: { padding: 12, borderRadius: 12, borderWidth: 1, gap: 8, marginBottom: ScreenLayout.gap },
  user: { alignSelf: 'flex-end', maxWidth: '92%' }, assistant: { alignSelf: 'stretch' },
  text: { fontSize: 14, lineHeight: 22 }, bold: { fontWeight: '700' }, link: { color: BrandColors.primary, fontSize: 14, fontWeight: '600' },
  line: { paddingVertical: 2 }, table: { borderWidth: 1, borderRadius: 8 }, tableRow: { flexDirection: 'row' }, cell: { width: 155, padding: 9 },
  grow: { flex: 1 }, file: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 8, padding: 10 },
  fileName: { fontSize: 14, lineHeight: 20, fontWeight: '600' }, caption: { fontSize: 12, lineHeight: 18 }, icon: { padding: 8 },
  record: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 8, padding: 10 },
  sources: { borderTopWidth: 1, paddingTop: 8 }, chart: { gap: 10, padding: 10, borderRadius: 8, borderWidth: 1 }, chartPoint: { gap: 4 }, track: { height: 8, borderRadius: 4, overflow: 'hidden' }, bar: { height: 8, borderRadius: 4 },
});
