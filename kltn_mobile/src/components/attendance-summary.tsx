import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { attendanceDate, attendanceTime, attendanceTodayLabel } from '@/utils/attendance';
import type { AttendanceToday } from '@/utils/types';

export function AttendanceSummary({ attendance }: { attendance: AttendanceToday | null }) {
  const theme = useTheme();
  const latestTime = attendance?.checkOutTime || attendance?.checkInTime;
  const action = attendance?.nextAction === 'checkin' ? 'Check-in' : attendance?.nextAction === 'checkout' ? 'Check-out' : 'Xem chấm công';

  return <View style={[styles.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
    <View style={styles.details}>
      <Text accessibilityRole="header" style={[styles.status, { color: theme.text }]}>{attendanceTodayLabel(attendance)}</Text>
      <Text style={[styles.time, { color: theme.textSecondary }]}>{attendance ?
        `${attendanceDate(attendance.date)}${latestTime ? ` · ${attendanceTime(latestTime)}` : ''}` :
        'Chưa tải được dữ liệu'}</Text>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={() => router.push('/(tabs)/attendance')}
      style={({ pressed }) => [styles.button, { backgroundColor: pressed ? BrandColors.primaryPressed : BrandColors.primary }]}>
      <Text style={[styles.buttonText, { color: BrandColors.onPrimary }]}>{action}</Text>
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three,
    borderWidth: 1, borderRadius: Spacing.three, marginBottom: Spacing.four },
  details: { flex: 1, minWidth: 0, gap: Spacing.one },
  status: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  time: { fontSize: 12, lineHeight: 18 },
  button: { minHeight: 44, minWidth: 96, maxWidth: '45%', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderRadius: Spacing.two },
  buttonText: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
});
