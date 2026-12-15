import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ProfileButton } from './profile-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { chatInitials } from '@/utils/chat';

export function ChatAvatar({ name }: { name: string }) {
  const theme = useTheme();
  return <View accessible={false} style={[styles.avatar, { backgroundColor: theme.brandSurface }]}>
    <Text style={styles.initials}>{chatInitials(name)}</Text>
  </View>;
}
export function ChatStatus({ message, loading = false, error = false, retry }: {
  message: string; loading?: boolean; error?: boolean; retry?: () => void;
}) {
  const theme = useTheme();
  return <View style={styles.status}>
    {loading ? <ActivityIndicator color={BrandColors.primary} accessibilityLabel={message} /> : null}
    <Text accessibilityRole={error ? 'alert' : undefined} style={[styles.message, { color: error ? theme.error : theme.textSecondary }]}>{message}</Text>
    {retry ? <ProfileButton title="Thử lại" secondary onPress={retry} /> : null}
  </View>;
}
const styles = StyleSheet.create({
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  initials: { color: BrandColors.primary, fontSize: 15, fontWeight: '600' },
  status: { alignItems: 'center', padding: Spacing.three, gap: Spacing.three },
  message: { fontSize: 14, lineHeight: 21, textAlign: 'center' },
});
