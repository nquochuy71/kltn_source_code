import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lookupService } from '@/services/lookup.service';
import { getAuthSessionVersion } from '@/utils/token-storage';

export function LookupEntry() {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    const version = getAuthSessionVersion();
    void lookupService.access().then(data => {
      if (active && version === getAuthSessionVersion()) setVisible(data.customers || data.contracts);
    }).catch(() => { if (active && version === getAuthSessionVersion()) setVisible(false); });
    return () => { active = false; };
  }, []));
  if (!visible) return null;
  return <Pressable accessibilityRole="button" accessibilityLabel="Tra cứu khách hàng và hợp đồng"
    onPress={() => router.push('/lookup' as Href)}
    style={[styles.entry, { backgroundColor: theme.background, borderColor: theme.border }]}>
    <View style={[styles.icon, { backgroundColor: theme.brandSurface }]}>
      <Ionicons name="business-outline" size={23} color={BrandColors.primary} />
    </View>
    <View style={styles.text}>
      <Text style={[styles.title, { color: theme.text }]}>Khách hàng & Hợp đồng</Text>
      <Text style={[styles.subtitle, { color: theme.textSecondary }]}>Tra cứu hồ sơ và hợp đồng dịch vụ</Text>
    </View>
    <Ionicons name="chevron-forward" size={19} color={theme.textSecondary} />
  </Pressable>;
}

const styles = StyleSheet.create({
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 1 },
  icon: { width: 44, height: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 4 }, title: { fontSize: 16, fontWeight: '700' },
  subtitle: { fontSize: 12, lineHeight: 18 },
});
