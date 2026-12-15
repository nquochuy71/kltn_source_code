import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useNotificationStore } from '@/stores/notification.store';

export function NotificationButton() {
  const theme = useTheme();
  const unreadCount = useNotificationStore(state => state.unreadCount);
  return <Pressable accessibilityRole="button"
    accessibilityLabel={unreadCount ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo'}
    onPress={() => router.navigate('/notifications')} style={({ pressed }) => [styles.button, { opacity: pressed ? 0.6 : 1 }]}>
    <Ionicons name="notifications-outline" size={24} color={theme.text} accessible={false} />
    {unreadCount !== null && unreadCount > 0 ? <View style={[styles.badge, { backgroundColor: BrandColors.primary }]}>
      <Text style={[styles.count, { color: BrandColors.onPrimary }]}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
    </View> : null}
  </Pressable>;
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 1, right: 0, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 3,
    alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 10, lineHeight: 14, fontWeight: '600' },
});
