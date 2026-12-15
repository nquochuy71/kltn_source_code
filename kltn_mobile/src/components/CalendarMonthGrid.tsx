import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { calendarAddMonths, calendarDateLabel, calendarGrid } from '@/utils/calendar';
import type { CalCategory } from '@/utils/types';

export const calendarCategory = {
  event: { label: 'Sự kiện', icon: 'calendar-outline', color: 'remote', surface: 'backgroundElement' },
  task: { label: 'Công việc', icon: 'checkbox-outline', color: 'taskCategoryText', surface: 'taskCategorySurface' },
  contract: { label: 'Hợp đồng', icon: 'document-text-outline', color: 'warning', surface: 'warningSurface' },
  invoice: { label: 'Thu phí', icon: 'wallet-outline', color: 'error', surface: 'dangerSurface' },
  leave: { label: 'Nghỉ phép', icon: 'sunny-outline', color: 'calendarLeave', surface: 'calendarLeaveSurface' },
  holiday: { label: 'Lịch làm việc', icon: 'flag-outline', color: 'success', surface: 'successSurface' },
} as const;

const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function CalendarMonthGrid({ month, selected, today, onMonth, onSelect, dots, onToday }: {
  month: string;
  selected: string;
  today: string;
  onMonth: (date: string) => void;
  onSelect: (date: string) => void;
  dots?: Map<string, CalCategory[]>;
  onToday?: () => void;
}) {
  const theme = useTheme();
  const date = calendarGrid(month);
  const [year, number] = month.split('-');
  const navigate = (delta: number) => onMonth(calendarAddMonths(month, delta));
  return <View style={[styles.card, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
    <View style={styles.heading}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Tháng {Number(number)}, {year}</Text>
        {onToday && <Pressable accessibilityRole="button" onPress={onToday} style={[styles.today, { backgroundColor: theme.brandSurface }]}>
          <Text style={[styles.todayText, { color: theme.text }]}>Hôm nay</Text>
        </Pressable>}
      </View>
      <View style={styles.navigation}>
        <Pressable accessibilityRole="button" accessibilityLabel="Tháng trước" onPress={() => navigate(-1)} style={styles.arrow}>
          <Ionicons name="chevron-back" size={19} color={theme.text} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Tháng sau" onPress={() => navigate(1)} style={styles.arrow}>
          <Ionicons name="chevron-forward" size={19} color={theme.text} />
        </Pressable>
      </View>
    </View>
    <View style={styles.row}>
      {weekdays.map(day => <Text key={day} style={[styles.weekday, { color: theme.textSecondary }]}>{day}</Text>)}
    </View>
    {Array.from({ length: date.length / 7 }, (_, row) => <View key={date[row * 7]} style={styles.row}>
      {date.slice(row * 7, row * 7 + 7).map(day => {
        const active = day === selected;
        const current = day === today;
        const categories = dots?.get(day) ?? [];
        return <Pressable key={day} accessibilityRole="button" accessibilityState={{ selected: active }}
          accessibilityLabel={`${calendarDateLabel(day)}${current ? ', hôm nay' : ''}${categories.length ? `, ${categories.map(category => calendarCategory[category].label).join(', ')}` : ''}`}
          onPress={() => onSelect(day)}
          style={({ pressed }) => [styles.day, pressed && { backgroundColor: theme.pressedCardSurface }]}>
          <View style={[styles.dayNumber, active ? { backgroundColor: BrandColors.primary } : current && { borderColor: theme.textSecondary, borderWidth: 1 }]}>
            <Text style={[styles.number, { color: active ? BrandColors.onPrimary : day.slice(0, 7) === month.slice(0, 7) ? theme.text : theme.textSecondary,
              opacity: !active && !current && day.slice(0, 7) !== month.slice(0, 7) ? 0.65 : 1 }]}>{Number(day.slice(-2))}</Text>
          </View>
          {dots && <View style={styles.dots}>{categories.slice(0, 4).map(category =>
            <View key={category} style={[styles.dot, { backgroundColor: theme[calendarCategory[category].color] }]} />)}
          </View>}
        </Pressable>;
      })}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: 10, borderWidth: 1, borderTopWidth: 3, borderTopColor: BrandColors.primary, borderRadius: 16 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingLeft: 6, flexWrap: 'wrap' },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, flexShrink: 1 },
  title: { fontSize: 16, fontWeight: '800' },
  navigation: { flexDirection: 'row', alignItems: 'center' },
  arrow: { height: 44, width: 36, alignItems: 'center', justifyContent: 'center' },
  today: { minHeight: 34, borderRadius: 20, paddingHorizontal: 8, justifyContent: 'center' },
  todayText: { fontSize: 11, fontWeight: '700' },
  row: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', paddingBottom: 5, fontSize: 11, fontWeight: '700' },
  day: { flex: 1, minHeight: 43, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 12 },
  dayNumber: { minWidth: 30, minHeight: 30, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  number: { fontSize: 13, fontWeight: '700' },
  dots: { minHeight: 5, flexDirection: 'row', gap: 2 },
  dot: { width: 4, height: 4, borderRadius: 2 },
});
