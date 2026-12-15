import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors, DangerColors, ScreenLayout, TextStyles } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { LeavePeriod, MyLeaveList } from '@/utils/types';

export const LEAVE_PERIODS: { value: LeavePeriod; label: string; detail: string }[] = [
  { value: 'FULL_DAY', label: 'Cả ngày', detail: '' },
  { value: 'MORNING', label: 'Buổi sáng', detail: '(0,5 ngày)' },
  { value: 'AFTERNOON', label: 'Buổi chiều', detail: '(0,5 ngày)' },
];
export const leavePeriodLabel = (period: LeavePeriod) => LEAVE_PERIODS.find(item => item.value === period)?.label || 'Cả ngày';

export function LeavePage({ title, children, footer, actions, refreshing = false, onRefresh }: {
  title: string; children: ReactNode; footer?: ReactNode; actions?: ReactNode; refreshing?: boolean; onRefresh?: () => void;
}) {
  const theme = useTheme();
  return <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top', 'bottom']}>
    <View style={[styles.header, { borderColor: theme.border }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.iconButton}>
        <Ionicons name="arrow-back" size={21} color={theme.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
      {actions}
    </View>
    <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: theme.attendanceSurface }}
        contentContainerStyle={styles.content} refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BrandColors.primary} colors={[BrandColors.primary]} /> : undefined}>
        <View style={styles.column}>{children}</View>
      </ScrollView>
      {footer ? <View style={[styles.footer, { backgroundColor: theme.background, borderColor: theme.border }]}><View style={styles.footerContent}>{footer}</View></View> : null}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

export function LeaveCard({ children, title }: { children: ReactNode; title?: string }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
    {title ? <Text style={[styles.label, { color: theme.text }]}>{title}</Text> : null}{children}
  </View>;
}

export function LeaveEmptyState({ message = 'Chưa có đơn trong trạng thái này.' }: { message?: string }) {
  const theme = useTheme();
  return <View style={styles.empty}><Text accessibilityLiveRegion="polite" style={[styles.emptyText, { color: theme.textSecondary }]}>{message}</Text></View>;
}

export function LeaveButton({ title, onPress, secondary, danger, filled, busy, disabled, icon }: {
  title: string; onPress: () => void; secondary?: boolean; danger?: boolean; filled?: boolean; busy?: boolean; disabled?: boolean; icon?: ComponentProps<typeof Ionicons>['name'];
}) {
  const theme = useTheme();
  const color = danger ? filled ? DangerColors.foreground : theme.error : secondary ? theme.textSecondary : BrandColors.onPrimary;
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: Boolean(disabled || busy), busy }} disabled={disabled || busy} onPress={onPress}
    style={({ pressed }) => [styles.button, { backgroundColor: danger && filled ? DangerColors.background : secondary || danger ? theme.background : BrandColors.primary,
      borderColor: danger ? filled ? DangerColors.background : theme.error : secondary ? theme.border : BrandColors.primary, opacity: disabled || busy ? 0.5 : pressed ? 0.8 : 1 }]}>
    {busy ? <ActivityIndicator size="small" color={color} /> : icon ? <Ionicons name={icon} size={16} color={color} /> : null}
    <Text style={[styles.buttonLabel, { color }]}>{title}</Text>
  </Pressable>;
}

export function LeaveBalance({ data }: { data: MyLeaveList }) {
  const theme = useTheme();
  return <View style={styles.row}>
    {[
      { label: 'Có thể đăng ký', value: data.balance.available, color: BrandColors.primary, icon: 'calendar-outline' as const },
      { label: 'Đã sử dụng', value: data.balance.leaveUsed, color: theme.primary, icon: 'checkmark-circle-outline' as const },
      { label: 'Đang giữ', value: data.balance.pendingDays, color: theme.warning, icon: 'time-outline' as const },
    ].map(item => <View key={item.label} style={[styles.metric, { backgroundColor: theme.background, borderColor: theme.border }]}>
      <View style={styles.metricHeading}><Ionicons name={item.icon} color={item.color} size={13} /><Text style={[styles.metricLabel, { color: item.color }]}>{item.label}</Text></View>
      <Text style={[styles.metricValue, { color: item.color }]}>{item.value.toLocaleString('vi-VN')} <Text style={[styles.unit, { color: theme.textSecondary }]}>ngày</Text></Text>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, header: { flexDirection: 'row', alignItems: 'center', minHeight: ScreenLayout.headerHeight, paddingHorizontal: 6, borderBottomWidth: 1, gap: 4 },
  iconButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }, title: { flex: 1, ...TextStyles.screenTitle },
  content: { padding: ScreenLayout.padding, alignItems: 'center', flexGrow: 1 }, column: { width: '100%', maxWidth: ScreenLayout.maxWidth, gap: ScreenLayout.gap, paddingBottom: ScreenLayout.padding, flexGrow: 1 },
  empty: { flexGrow: 1, minHeight: 160, alignItems: 'center', justifyContent: 'center', padding: 24 }, emptyText: { fontSize: 13, lineHeight: 21, textAlign: 'center' },
  footer: { borderTopWidth: 1, padding: 12, alignItems: 'center' }, footerContent: { width: '100%', maxWidth: 520, flexDirection: 'row', gap: 10 },
  card: { padding: ScreenLayout.cardPadding, borderWidth: 1, borderRadius: 12, gap: ScreenLayout.gap }, label: { fontSize: 13, fontWeight: '700', lineHeight: 19 },
  button: { minHeight: 44, borderWidth: 1, borderRadius: 7, paddingHorizontal: 12, paddingVertical: 10, gap: 6, justifyContent: 'center', alignItems: 'center', flexDirection: 'row' },
  buttonLabel: { fontSize: 13, fontWeight: '700', flexShrink: 1 }, row: { flexDirection: 'row', gap: 6 },
  metric: { flex: 1, minWidth: 0, paddingHorizontal: 8, paddingVertical: 12, borderRadius: 10, borderWidth: 1, gap: 5 }, metricHeading: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  metricLabel: { flexShrink: 1, fontSize: 10, fontWeight: '600' }, metricValue: { fontSize: 21, lineHeight: 26, fontWeight: '700' }, unit: { fontSize: 11, fontWeight: '400' },
});
