import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import type { CalCategory } from '@/utils/types';
import { calendarCategory } from './CalendarMonthGrid';

export function CalendarCategoryChips({ hidden, onToggle }: {
  hidden: CalCategory[]; onToggle: (category: CalCategory) => void;
}) {
  const theme = useTheme();
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
    {(Object.keys(calendarCategory) as CalCategory[]).map(category => {
      const data = calendarCategory[category];
      const active = !hidden.includes(category);
      return <Pressable key={category} accessibilityRole="button" accessibilityState={{ selected: active }}
        onPress={() => onToggle(category)}
        style={[styles.chip, { backgroundColor: active ? theme[data.surface] : theme.background, borderColor: active ? theme.attendanceBorder : theme.border }]}>
        <View style={[styles.dot, { backgroundColor: active ? theme[data.color] : theme.textSecondary }]} />
        <Text style={[styles.text, { color: active ? theme.text : theme.textSecondary }]}>{data.label}</Text>
      </Pressable>;
    })}
  </ScrollView>;
}

const styles = StyleSheet.create({
  row: { gap: 6, paddingVertical: 1 },
  chip: { borderWidth: 1, borderRadius: 20, minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { fontSize: 12, fontWeight: '600' },
});
