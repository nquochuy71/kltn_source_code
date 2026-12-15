import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { leaveService } from '@/services/leave.service';
import { leaveData } from '@/utils/leave';
import { getAuthSessionVersion } from '@/utils/token-storage';

export function LeaveEntry() {
  const theme = useTheme();
  const [pending, setPending] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true; const version = getAuthSessionVersion();
    void leaveService.getMine('ALL', 1, 1).then(leaveData).then(data => { if (active && version === getAuthSessionVersion()) setPending(data.canApprove ? data.approvalPending : 0); })
      .catch(() => { if (active && version === getAuthSessionVersion()) setPending(0); });
    return () => { active = false; };
  }, []));
  return <Pressable accessibilityRole="button" accessibilityLabel="Đơn từ" onPress={() => router.push('/leave' as Href)} style={[styles.entry, { backgroundColor: theme.background, borderColor: theme.border }]}>
    <View style={[styles.icon, { backgroundColor: theme.brandSurface }]}><Ionicons name="documents-outline" size={23} color={BrandColors.primary} /></View>
    <View style={styles.text}><Text style={[styles.title, { color: theme.text }]}>Đơn từ</Text><Text style={[styles.subtitle, { color: theme.textSecondary }]}>Nghỉ phép / WFH · Đơn của tôi</Text></View>
    {pending ? <View style={[styles.badge, { backgroundColor: theme.unreadBadge }]}><Text style={[styles.count, { color: theme.onUnreadBadge }]}>{pending > 99 ? '99+' : pending}</Text></View> : null}
    <Ionicons name="chevron-forward" size={19} color={theme.textSecondary} />
  </Pressable>;
}

const styles = StyleSheet.create({
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 1 }, icon: { width: 44, height: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 4 }, title: { fontSize: 16, fontWeight: '700' }, subtitle: { fontSize: 12, lineHeight: 18 }, badge: { minWidth: 22, height: 22, paddingHorizontal: 5, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }, count: { fontSize: 11, fontWeight: '700' },
});
