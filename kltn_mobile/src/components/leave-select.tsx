import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function LeaveSelect({ label, value, options, onChange, disabled }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; disabled?: boolean;
}) {
  const theme = useTheme(), [open, setOpen] = useState(false);
  const selected = options.find(option => option.value === value);
  return <>
    <Pressable accessibilityRole="combobox" accessibilityLabel={label} accessibilityValue={{ text: selected?.label || 'Chọn loại nghỉ phép' }}
      accessibilityState={{ expanded: open, disabled }} disabled={disabled || !options.length} onPress={() => setOpen(true)}
      style={[styles.field, { backgroundColor: theme.background, borderColor: theme.border, opacity: disabled ? 0.5 : 1 }]}>
      <Text style={[styles.value, { color: selected ? theme.text : theme.textSecondary }]}>{selected?.label || 'Chọn loại nghỉ phép'}</Text>
      <Ionicons name="chevron-down" size={18} color={theme.textSecondary} />
    </Pressable>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={[styles.backdrop, { backgroundColor: theme.modalBackdrop }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng lựa chọn loại nghỉ phép" style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
        <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{label}</Text>
          <ScrollView keyboardShouldPersistTaps="handled">{options.map(option => <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.label}
            accessibilityState={{ selected: option.value === value, disabled }} disabled={disabled} onPress={() => { onChange(option.value); setOpen(false); }}
            style={[styles.option, { backgroundColor: option.value === value ? theme.brandSurface : theme.background, borderColor: theme.border }]}>
            <Text style={[styles.value, { color: option.value === value ? BrandColors.primary : theme.text }]}>{option.label}</Text>
            <Ionicons name={option.value === value ? 'checkmark-circle' : 'ellipse-outline'} size={19} color={option.value === value ? BrandColors.primary : theme.textSecondary} />
          </Pressable>)}</ScrollView>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.close} onPress={() => setOpen(false)}><Text style={{ color: BrandColors.primary, fontWeight: '600' }}>Đóng</Text></Pressable>
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, padding: 12, borderRadius: 7, borderWidth: 1 }, value: { flex: 1, fontSize: 13, lineHeight: 19 },
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }, dialog: { width: '100%', maxWidth: 440, maxHeight: '75%', borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  title: { padding: 16, fontSize: 16, fontWeight: '700' }, option: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth },
  close: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
