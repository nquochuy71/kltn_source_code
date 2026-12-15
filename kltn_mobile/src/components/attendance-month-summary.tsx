import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { AttendanceHistory } from '@/utils/types';

const SIZE = 116;
const STROKE = 6;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const count = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

export function AttendanceMonthSummary({ history }: { history: AttendanceHistory }) {
  const theme = useTheme();
  const { creditedDays, elapsedScheduledDays, lateCount } = history.summary;
  const missingDays = history.summary.missingDays ?? Math.max(0, Math.round((elapsedScheduledDays - creditedDays) * 100_000) / 100_000);
  const expectedDays = elapsedScheduledDays + (history.summary.calendarCreditDays ?? 0);
  const progress = expectedDays > 0 ? Math.min(1, Math.max(0, creditedDays / expectedDays)) : 0;
  const monthLabel = history.month.split('-').reverse().join('/');

  return <View accessible accessibilityLabel={`Công tháng ${monthLabel}: ghi nhận ${count(creditedDays)} trên ${count(expectedDays)} công dự kiến đã đến hạn; thiếu ${count(missingDays)} công; ${lateCount} lần đi muộn.`}
    style={[styles.card, { borderColor: theme.border, backgroundColor: theme.background }]}>
    <Text style={[styles.title, { color: theme.text }]}>CÔNG THÁNG {monthLabel}</Text>
    <View style={styles.ring}>
      <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} accessible={false} style={StyleSheet.absoluteFill}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke={theme.backgroundElement} strokeWidth={STROKE} />
        {progress > 0 ? <Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke={BrandColors.primary}
          strokeWidth={STROKE} strokeLinecap="round" strokeDasharray={[CIRCUMFERENCE, CIRCUMFERENCE]}
          strokeDashoffset={CIRCUMFERENCE * (1 - progress)} transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} /> : null}
      </Svg>
      <View style={styles.ratio}>
        <Text style={[styles.credited, { color: BrandColors.primary }]}>{count(creditedDays)}</Text>
        <Text style={[styles.standard, { color: theme.textSecondary }]}>/ {count(expectedDays)}</Text>
      </View>
    </View>
    <Text style={[styles.caption, { color: theme.textSecondary }]}>Ghi nhận / Công dự kiến đã đến hạn</Text>
    <View style={styles.notes}>
      <Text style={[styles.note, { color: missingDays > 0 ? theme.error : theme.textSecondary }]}>Thiếu {count(missingDays)} công</Text>
      <Text style={[styles.note, { color: lateCount > 0 ? theme.error : theme.textSecondary }]}>{lateCount} lần đi muộn</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', gap: Spacing.two, marginHorizontal: Spacing.four, padding: Spacing.three, borderWidth: 1, borderRadius: Spacing.three },
  title: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
  ring: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  ratio: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.one },
  credited: { fontSize: 24, lineHeight: 32, fontWeight: '700' },
  standard: { fontSize: 18, lineHeight: 26 },
  caption: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
  notes: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: Spacing.three, rowGap: Spacing.one },
  note: { fontSize: 12, lineHeight: 18, fontWeight: '500' },
});
