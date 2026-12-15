import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/hooks/use-theme';

export function SummaryTiles({ items }: { items: { label: string; value: string }[] }) {
  const theme = useTheme();
  return <View style={styles.row}>
    {items.map(({ label, value }) => <View key={label} style={[styles.tile, { backgroundColor: theme.attendanceSurface, borderColor: theme.attendanceBorder }]}>
      <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
      <Text style={[styles.value, { color: theme.text }]}>{value}</Text>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flex: 1, minWidth: 95, borderWidth: 1, borderRadius: 12, gap: 4, paddingVertical: 9, paddingHorizontal: 10 },
  label: { fontSize: 12, lineHeight: 16 },
  value: { fontSize: 16, lineHeight: 21, fontWeight: '700' },
});
