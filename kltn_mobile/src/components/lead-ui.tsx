import { useState, type ComponentProps, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import * as Linking from 'expo-linking';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
type Icon = ComponentProps<typeof Ionicons>['name'];

export const leadStatuses = {
  NEW: 'Mới tiếp nhận', QUALIFYING: 'Đang tư vấn', QUOTED: 'Đã báo giá',
  WAITING_SIGN: 'Chờ ký HĐ', WON: 'Thành công', LOST: 'Thất bại',
};
export const leadMoney = (value: string) => `${value.replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`;
export const leadError = (error: unknown) => error instanceof Error ? error.message : 'Vui lòng thử lại.';

export function LeadScreen({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const theme = useTheme();
  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.attendanceSurface }}>
    <View style={[styles.header, { borderColor: theme.attendanceBorder, backgroundColor: theme.background }]}>
      <LeadButton label="Quay lại" icon="arrow-back" iconOnly onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} />
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
      {action}
    </View>
    {children}
  </SafeAreaView>;
}
export function LeadButton({ label, onPress, primary, disabled, selected, icon, iconOnly, chip }: {
  label: string; onPress: () => void; primary?: boolean; disabled?: boolean; selected?: boolean; icon?: Icon; iconOnly?: boolean; chip?: boolean;
}) {
  const theme = useTheme();
  const color = primary && !disabled ? BrandColors.onPrimary : disabled ? theme.textSecondary : selected || icon ? BrandColors.primary : theme.text;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }} onPress={onPress} disabled={disabled}
    style={({ pressed }) => [styles.button, chip && styles.chip, iconOnly && styles.iconButton, {
      backgroundColor: disabled ? theme.backgroundElement : primary ? (pressed ? BrandColors.primaryPressed : BrandColors.primary)
        : pressed ? theme.pressedCardSurface : icon || selected ? theme.brandSurface : theme.background,
      borderColor: selected ? theme.pressedCardBorder : theme.attendanceBorder,
    }]}>
    {icon && <Ionicons name={icon} size={iconOnly ? 20 : 16} color={color} />}
    {!iconOnly && <Text style={{ color, fontSize: 13, fontWeight: '600', flexShrink: 1 }}>{label}</Text>}
  </Pressable>;
}
export function LeadIcon({ icon }: { icon: Icon }) {
  const theme = useTheme();
  return <View style={[styles.icon, { backgroundColor: theme.shortcutIconSurface }]}>
    <Ionicons name={icon} size={19} color={theme.shortcutIcon} />
  </View>;
}
export function LeadCard({ children, title, icon, accent }: { children: ReactNode; title?: string; icon?: Icon; accent?: boolean }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.background, borderColor: theme.attendanceBorder },
    accent && { borderTopWidth: 3, borderTopColor: BrandColors.primary }]}>
    {title && <View style={styles.sectionHeading}>{icon && <LeadIcon icon={icon} />}
      <Text accessibilityRole="header" style={{ color: theme.text, fontSize: 16, fontWeight: '700' }}>{title}</Text></View>}
    {children}
  </View>;
}
export function LeadInput({ label, search, ...props }: TextInputProps & { label: string; search?: boolean }) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return <View style={{ gap: 5 }}>
    {!search && <Text style={{ color: theme.textSecondary, fontSize: 13, fontWeight: '600' }}>{label}</Text>}
    <View style={[styles.inputShell, { borderColor: focused ? BrandColors.primary : theme.attendanceBorder, backgroundColor: search ? theme.background : theme.attendanceSurface }]}>
      {search && <Ionicons name="search-outline" size={19} color={BrandColors.primary} />}
      <TextInput {...props} accessibilityLabel={label} placeholderTextColor={theme.textSecondary}
        onFocus={event => { setFocused(true); props.onFocus?.(event); }}
        onBlur={event => { setFocused(false); props.onBlur?.(event); }}
        style={[styles.input, props.multiline && { minHeight: 76, textAlignVertical: 'top' }, { color: theme.text }, props.style]} />
    </View>
  </View>;
}
export function LeadStatusBadge({ status }: { status: keyof typeof leadStatuses }) {
  const theme = useTheme();
  const color = status === 'WON' ? theme.success : status === 'LOST' ? theme.error : status === 'WAITING_SIGN' ? theme.warning : BrandColors.primary;
  const backgroundColor = status === 'WON' ? theme.successSurface : status === 'LOST' ? theme.dangerSurface : status === 'WAITING_SIGN' ? theme.warningSurface : theme.brandSurface;
  return <Text style={[styles.badge, { color, backgroundColor }]}>{leadStatuses[status]}</Text>;
}
export async function openContact(url: string) {
  try {
    if (!await Linking.canOpenURL(url)) throw new Error('Thiết bị chưa có ứng dụng phù hợp.');
    await Linking.openURL(url);
  } catch (error) { Alert.alert('Không thể mở tác vụ', leadError(error)); }
}
export async function copyContactValue(value: string, label: string) {
  try {
    const copied = await Clipboard.setStringAsync(value);
    Alert.alert(copied ? `Đã sao chép ${label}` : `Không thể sao chép ${label}`);
  } catch (error) { Alert.alert('Không thể sao chép', leadError(error)); }
}
export function LeadContactButtons({ phone, email, compact }: { phone: string | null; email?: string | null; compact?: boolean }) {
  return <View style={styles.row}>
    {phone && <>
      <LeadButton label="Gọi điện" icon="call-outline" iconOnly={compact} onPress={() => void openContact(`tel:${phone.replace(/[^\d+]/g, '')}`)} />
      <LeadButton label="Sao chép SĐT" icon="copy-outline" iconOnly={compact} onPress={() => void copyContactValue(phone, 'số điện thoại')} />
    </>}
    {email && <LeadButton label="Gửi email" icon="mail-outline" iconOnly={compact} onPress={() => void openContact(`mailto:${encodeURIComponent(email)}`)} />}
  </View>;
}
export const leadContent = { padding: 16, gap: 12 };
const styles = StyleSheet.create({
  title: { flex: 1, fontSize: 18, fontWeight: '700' },
  header: { paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', gap: 12, alignItems: 'center', borderBottomWidth: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { borderRadius: 10, borderWidth: 1, paddingHorizontal: 11, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  chip: { borderRadius: 22, paddingHorizontal: 13 },
  iconButton: { width: 44, paddingHorizontal: 0, borderWidth: 0 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  badge: { alignSelf: 'flex-start', borderRadius: 16, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 4, fontWeight: '700', fontSize: 12 },
  card: { borderRadius: 15, borderWidth: 1, padding: 14, gap: 11 },
  inputShell: { borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 8 },
});
