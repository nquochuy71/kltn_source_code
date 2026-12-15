import { useState } from 'react';
import { Keyboard, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { BrandColors, ScreenLayout, Spacing, TextStyles } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { displayProfileDate } from '@/utils/profile';

function pickerDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

function dateValue(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function ProfileDateField({ label, value, onChange, disabled = false, testID }: {
  label: string; value: string; onChange: (value: string) => void; disabled?: boolean; testID?: string;
}) {
  const theme = useTheme();
  const [today] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => pickerDate(value) ?? today);
  const choose = (date: Date) => { onChange(dateValue(date)); setOpen(false); };
  const clear = () => { onChange(''); setOpen(false); };

  return <View testID={testID} style={styles.field}>
    <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
    <View style={[styles.input, { borderColor: theme.border, opacity: disabled ? 0.6 : 1 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${displayProfileDate(value) || 'Chọn ngày'}`}
        accessibilityState={{ disabled }} disabled={disabled} style={styles.openButton}
        onPress={() => { Keyboard.dismiss(); setDraft(pickerDate(value) ?? today); setOpen(true); }}>
        <Text style={[styles.value, { color: value ? theme.text : theme.textSecondary }]}>{displayProfileDate(value) || 'Chọn ngày'}</Text>
        <Ionicons name="calendar-outline" size={20} color={BrandColors.primary} />
      </Pressable>
      {value ? <Pressable accessibilityRole="button" accessibilityLabel={`Xóa ${label.toLowerCase()}`} disabled={disabled} onPress={clear} style={styles.clearButton}>
        <Ionicons name="close-circle-outline" size={21} color={theme.textSecondary} />
      </Pressable> : null}
    </View>
    {open && Platform.OS === 'android' ? <DateTimePicker value={draft} mode="date" presentation="dialog" maximumDate={today}
      accentColor={BrandColors.primary} positiveButton={{ label: 'Chọn' }} negativeButton={{ label: 'Hủy' }}
      onValueChange={(_event, date) => choose(date)} onDismiss={() => setOpen(false)} /> : null}
    {Platform.OS === 'ios' ? <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={[styles.backdrop, { backgroundColor: theme.modalBackdrop }]}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Đóng lịch" onPress={() => setOpen(false)} />
        <View accessibilityViewIsModal style={[styles.calendar, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.calendarTitle, { color: theme.text }]}>{label}</Text>
          <DateTimePicker value={draft} mode="date" display="inline" locale="vi-VN" maximumDate={today}
            accentColor={BrandColors.primary} style={styles.picker} onValueChange={(_event, date) => setDraft(date)} />
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={styles.actionButton}><Text style={{ color: theme.textSecondary }}>Hủy</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => choose(draft)} style={styles.actionButton}><Text style={styles.confirmLabel}>Chọn ngày</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal> : null}
  </View>;
}

const styles = StyleSheet.create({
  field: { gap: Spacing.two }, label: TextStyles.label,
  input: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: Spacing.two },
  openButton: { flex: 1, minWidth: 0, minHeight: ScreenLayout.controlHeight, paddingHorizontal: ScreenLayout.padding, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  value: { flex: 1, ...TextStyles.body }, clearButton: { width: 44, height: ScreenLayout.controlHeight, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, padding: Spacing.two, justifyContent: 'center', alignItems: 'center' },
  calendar: { width: '100%', maxWidth: 420, borderRadius: Spacing.three, borderWidth: 1, padding: Spacing.two },
  calendarTitle: { fontSize: 18, fontWeight: '700', padding: Spacing.two }, picker: { width: '100%' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.two },
  actionButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.three },
  confirmLabel: { color: BrandColors.primary, fontWeight: '700' },
});
