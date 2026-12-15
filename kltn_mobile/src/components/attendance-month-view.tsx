import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AttendanceMonthSummary } from '@/components/attendance-month-summary';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ATTENDANCE_LABELS, attendanceCalendarWeeks, attendanceDate, attendanceTime } from '@/utils/attendance';
import type { AttendanceDay, AttendanceHistory } from '@/utils/types';

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const LOG_ROW_HEIGHT = 64;

export function AttendanceMonthView({ history, loading, scrollRef, onMonthChange, onCurrentMonth, showCurrentMonth }: {
  history: AttendanceHistory;
  loading: boolean;
  scrollRef: React.RefObject<ScrollViewInstance | null>;
  onMonthChange: (offset: number) => void;
  onCurrentMonth: () => void;
  showCurrentMonth: boolean;
}) {
  const theme = useTheme();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const logScroll = useRef<ScrollViewInstance>(null);
  const logTop = useRef(0);
  const weeks = attendanceCalendarWeeks(history.month, history.days);
  const days = [...history.days].sort((a, b) => a.date.localeCompare(b.date));
  const monthLabel = history.month.split('-').reverse().join('/');
  const selectedDay = days.find(day => day.date === selectedDate);

  const dayColor = (day: AttendanceDay) => {
    if (day.status === 'ABSENT' || day.status === 'REJECTED' || day.status === 'NEEDS_REVIEW') return theme.error;
    if (day.status === 'LATE' || (day.status === 'ON_TIME' && (!day.checkOutTime || day.isEarlyLeave)) || day.status === 'OTHER_LEAVE') return theme.warning;
    if (day.status === 'WFH_APPROVED') return theme.remote;
    if (day.status === 'PAID_LEAVE' || day.status === 'NOT_CHECKED_IN') return theme.primary;
    if (day.status === 'ON_TIME') return BrandColors.primary;
    return theme.textSecondary;
  };

  const selectDay = (date: string) => {
    setSelectedDate(date);
    scrollRef.current?.scrollTo({ y: logTop.current, animated: true });
    const index = days.findIndex(day => day.date === date);
    logScroll.current?.scrollTo({ y: Math.max(0, index) * LOG_ROW_HEIGHT, animated: true });
  };

  return <>
    <AttendanceMonthSummary history={history} />

    <View onLayout={event => { logTop.current = event.nativeEvent.layout.y; }}
      style={[styles.section, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <View style={[styles.sectionHeader, { borderBottomColor: theme.border }]}>
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.text }]}>Log chấm công hằng ngày</Text>
      </View>
      <View style={[styles.columns, styles.tableHeader, { backgroundColor: theme.backgroundElement }]}>
        <Text style={[styles.dateColumn, styles.columnLabel, { color: theme.textSecondary }]}>Ngày</Text>
        <Text style={[styles.timeColumn, styles.columnLabel, { color: theme.textSecondary }]}>Giờ vào</Text>
        <Text style={[styles.timeColumn, styles.columnLabel, { color: theme.textSecondary }]}>Giờ ra</Text>
        <Text style={[styles.creditColumn, styles.columnLabel, { color: theme.textSecondary }]}>Công</Text>
        <Text style={[styles.statusColumn, styles.columnLabel, { color: theme.textSecondary }]}>Trạng thái</Text>
      </View>
      {days.length ? <ScrollView ref={logScroll} nestedScrollEnabled style={styles.logScroll}>
        {days.map(day => <Pressable key={day.date} aria-selected={selectedDate === day.date} accessibilityRole="button"
          accessibilityLabel={`${attendanceDate(day.date)}, vào ${attendanceTime(day.checkInTime)}, ra ${attendanceTime(day.checkOutTime)}, ${day.creditedDays} công, ${ATTENDANCE_LABELS[day.status]}`}
          accessibilityHint="Xem chi tiết ngày công" onPress={() => setSelectedDate(day.date)}
          style={({ pressed }) => [styles.logRow, { borderTopColor: theme.border, backgroundColor: selectedDate === day.date || pressed ? theme.backgroundSelected : theme.background }]}>
          <View style={styles.columns}>
            <Text numberOfLines={1} style={[styles.dateColumn, styles.cell, { color: theme.text }]}>{attendanceDate(day.date).slice(0, 5)}</Text>
            <Text numberOfLines={1} style={[styles.timeColumn, styles.cell, { color: theme.text }]}>{attendanceTime(day.checkInTime)}</Text>
            <Text numberOfLines={1} style={[styles.timeColumn, styles.cell, { color: theme.text }]}>{attendanceTime(day.checkOutTime)}</Text>
            <Text numberOfLines={1} style={[styles.creditColumn, styles.cell, { color: theme.text }]}>{day.creditedDays.toLocaleString('vi-VN', { maximumFractionDigits: 5 })}</Text>
            <Text numberOfLines={2} style={[styles.statusColumn, styles.cell, { color: dayColor(day) }]}>{ATTENDANCE_LABELS[day.status]}</Text>
          </View>
        </Pressable>)}
      </ScrollView> : <Text style={[styles.empty, { color: theme.textSecondary }]}>Chưa có dữ liệu trong tháng.</Text>}
      {selectedDay ? <View style={[styles.selectedDetail, { borderTopColor: theme.border, backgroundColor: theme.backgroundElement }]}>
        <Text style={[styles.detailTitle, { color: theme.text }]}>{attendanceDate(selectedDay.date)} · {selectedDay.totalHours.toLocaleString('vi-VN')} giờ</Text>
        <Text style={[styles.caption, { color: theme.textSecondary }]}>
          {[ATTENDANCE_LABELS[selectedDay.status], selectedDay.isEarlyLeave ? 'Về sớm' : null, selectedDay.statusDetail].filter(Boolean).join(' · ')}
        </Text>
      </View> : null}
    </View>

    <View style={[styles.section, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <View style={[styles.sectionHeader, { borderBottomColor: theme.border }]}>
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.text }]}>Lịch công tháng</Text>
        <Text style={[styles.caption, { color: theme.textSecondary }]}>Chọn ngày để đối chiếu log chấm công.</Text>
      </View>
      <View style={styles.monthPicker}>
        <Pressable accessibilityRole="button" accessibilityLabel="Tháng trước" accessibilityState={{ disabled: loading || history.month === '0001-01' }}
          disabled={loading || history.month === '0001-01'} onPress={() => onMonthChange(-1)} style={styles.monthButton}>
          <Ionicons name="chevron-back" size={20} color={loading || history.month === '0001-01' ? theme.textSecondary : BrandColors.primary} />
        </Pressable>
        <View style={styles.monthLabel}>
          <Text style={[styles.month, { color: theme.text }]}>Tháng {monthLabel}</Text>
          {loading ? <ActivityIndicator size="small" accessibilityLabel="Đang tải bảng công" color={BrandColors.primary} /> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Tháng sau" accessibilityState={{ disabled: loading || history.month === '9999-12' }}
          disabled={loading || history.month === '9999-12'} onPress={() => onMonthChange(1)} style={styles.monthButton}>
          <Ionicons name="chevron-forward" size={20} color={loading || history.month === '9999-12' ? theme.textSecondary : BrandColors.primary} />
        </Pressable>
      </View>
      <View style={styles.week}>
        {WEEKDAYS.map(label => <Text key={label} style={[styles.weekday, { color: theme.textSecondary }]}>{label}</Text>)}
      </View>
      <View style={styles.calendar}>
        {weeks.map((week, weekIndex) => <View key={weekIndex} style={styles.week}>
          {week.map((day, column) => <View key={day?.date ?? `empty-${column}`} style={styles.calendarCell}>
            {day ? <Pressable accessibilityRole="button" accessibilityLabel={`${attendanceDate(day.date)}, ${ATTENDANCE_LABELS[day.status]}`}
              accessibilityHint="Cuộn đến ngày tương ứng trong log chấm công" aria-selected={selectedDate === day.date} accessibilityState={{ disabled: loading }}
              disabled={loading} onPress={() => selectDay(day.date)} style={({ pressed }) => [styles.calendarDay, {
                backgroundColor: selectedDate === day.date || pressed ? theme.backgroundSelected : theme.background,
              }]}>
              <Text style={[styles.dayNumber, { color: dayColor(day) }]}>{Number(day.date.slice(-2))}</Text>
            </Pressable> : null}
          </View>)}
        </View>)}
      </View>
      {showCurrentMonth ? <Pressable accessibilityRole="button" accessibilityLabel="Về tháng hiện tại" disabled={loading}
        onPress={onCurrentMonth} style={styles.currentMonthButton}>
        <Text style={[styles.currentMonthText, { color: BrandColors.primary }]}>Tháng hiện tại</Text>
      </Pressable> : null}
    </View>
  </>;
}

const styles = StyleSheet.create({
  caption: { fontSize: 12, lineHeight: 18 },
  section: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  sectionHeader: { padding: Spacing.three, borderBottomWidth: StyleSheet.hairlineWidth, gap: Spacing.one },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  columns: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  tableHeader: { minHeight: 44, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  columnLabel: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
  dateColumn: { flex: 1.1, minWidth: 0 },
  timeColumn: { flex: 1, minWidth: 0, textAlign: 'center' },
  creditColumn: { flex: 1.25, minWidth: 0, textAlign: 'center' },
  statusColumn: { flex: 1.55, minWidth: 0 },
  cell: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  logScroll: { maxHeight: 256 },
  logRow: { height: LOG_ROW_HEIGHT, justifyContent: 'center', paddingHorizontal: Spacing.three, borderTopWidth: StyleSheet.hairlineWidth },
  selectedDetail: { borderTopWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.one },
  detailTitle: { fontSize: 13, lineHeight: 20, fontWeight: '600' },
  empty: { padding: Spacing.three, fontSize: 14, lineHeight: 20 },
  monthPicker: { flexDirection: 'row', alignItems: 'center' },
  monthButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  monthLabel: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: Spacing.two },
  month: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, paddingVertical: Spacing.two, fontSize: 12, lineHeight: 18, textAlign: 'center', fontWeight: '500' },
  calendar: { paddingBottom: Spacing.two },
  calendarCell: { flex: 1, minWidth: 0, padding: Spacing.half },
  calendarDay: { minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: Spacing.two },
  dayNumber: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  currentMonthButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', padding: Spacing.two },
  currentMonthText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
