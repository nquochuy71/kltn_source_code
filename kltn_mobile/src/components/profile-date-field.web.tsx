import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ScreenLayout, Spacing, TextStyles } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function ProfileDateField({ label, value, onChange, disabled = false, testID }: {
  label: string; value: string; onChange: (value: string) => void; disabled?: boolean; testID?: string;
}) {
  const theme = useTheme();
  const [maximumDate] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  });
  return <View testID={testID} style={styles.field}>
    <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
    <input type="date" aria-label={label} value={value} max={maximumDate} disabled={disabled}
      onChange={event => { const selected = event.currentTarget.value; if (!selected || selected <= maximumDate) onChange(selected); }}
      style={{ minHeight: ScreenLayout.controlHeight, width: '100%', boxSizing: 'border-box', padding: ScreenLayout.padding, border: `1px solid ${theme.border}`,
        borderRadius: 8, fontSize: TextStyles.body.fontSize, lineHeight: `${TextStyles.body.lineHeight}px`, fontFamily: 'inherit', color: theme.text, backgroundColor: theme.background }} />
    {value ? <Pressable accessibilityRole="button" accessibilityLabel={`Xóa ${label.toLowerCase()}`} disabled={disabled}
      onPress={() => onChange('')} style={styles.clearButton}><Text style={{ color: theme.textSecondary }}>Xóa ngày đã chọn</Text></Pressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  field: { gap: Spacing.two }, label: TextStyles.label,
  clearButton: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-end' },
});
