import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { displayProfileDate } from '@/utils/profile';
import { leaveToday } from '@/utils/leave';

export function LeaveDateField({ label, value, onChange, disabled }: {
  label: string; value: string; onChange: (value: string) => void; disabled: boolean;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => (value || leaveToday()).slice(0, 7));
  const start = new Date(`${month}-01T00:00:00Z`);
  const year = start.getUTCFullYear(), monthIndex = start.getUTCMonth();
  const dayCount = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(start.getUTCDay()).fill(null), ...Array.from({ length: dayCount }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const shift = (delta: number) => setMonth(new Date(Date.UTC(year, monthIndex + delta, 1)).toISOString().slice(0, 7));
  return <View style={styles.field}>
    <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${displayProfileDate(value) || 'Chọn ngày'}`} disabled={disabled}
      onPress={() => { setMonth((value || leaveToday()).slice(0, 7)); setOpen(true); }}
      style={[styles.input, { borderColor: theme.border, opacity: disabled ? 0.6 : 1 }]}>
      <Text style={{ color: value ? theme.text : theme.textSecondary }}>{displayProfileDate(value) || 'Chọn ngày'}</Text>
      <Ionicons name="calendar-outline" size={18} color={BrandColors.primary} />
    </Pressable>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={[styles.backdrop, { backgroundColor: theme.modalBackdrop }]}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Đóng lịch" onPress={() => setOpen(false)} />
        <View accessibilityViewIsModal style={[styles.calendar, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.calendarTitle, { color: theme.text }]}>{label}</Text>
          <View style={styles.monthRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Tháng trước" style={styles.nav} onPress={() => shift(-1)}>
              <Ionicons name="chevron-back" size={22} color={BrandColors.primary} />
            </Pressable>
            <Text style={[styles.label, { color: theme.text }]}>Tháng {monthIndex + 1}/{year}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Tháng sau" style={styles.nav} onPress={() => shift(1)}>
              <Ionicons name="chevron-forward" size={22} color={BrandColors.primary} />
            </Pressable>
          </View>
          <View style={styles.grid}>
            {['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].map(day => <View key={day} style={styles.cell}>
              <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{day}</Text>
            </View>)}
            {cells.map((day, index) => {
              const iso = day ? `${month}-${String(day).padStart(2, '0')}` : '';
              return <View key={index} style={styles.cell}>{day ? <Pressable accessibilityRole="button"
                accessibilityLabel={displayProfileDate(iso)} accessibilityState={{ selected: value === iso }}
                style={[styles.day, { backgroundColor: value === iso ? BrandColors.primary : theme.background }]}
                onPress={() => { onChange(iso); setOpen(false); }}>
                <Text style={{ color: value === iso ? BrandColors.onPrimary : theme.text }}>{day}</Text>
              </Pressable> : null}</View>;
            })}
          </View>
          <Pressable accessibilityRole="button" style={styles.close} onPress={() => setOpen(false)}>
            <Text style={[styles.label, { color: BrandColors.primary }]}>Đóng</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  field: { flex: 1, minWidth: 0, gap: Spacing.two },
  label: { fontSize: 14, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: Spacing.two, paddingHorizontal: Spacing.two,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.one },
  backdrop: { flex: 1, padding: Spacing.three, justifyContent: 'center', alignItems: 'center' },
  calendar: { width: '100%', maxWidth: 380, borderRadius: Spacing.three, borderWidth: 1, padding: Spacing.three },
  calendarTitle: { fontSize: 18, fontWeight: '700' },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: Spacing.two },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' },
  day: { width: '100%', height: 44, borderRadius: Spacing.two, alignItems: 'center', justifyContent: 'center' },
  close: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.two },
});
