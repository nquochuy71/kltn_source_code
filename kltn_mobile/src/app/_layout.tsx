import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { useAuthStore } from '@/stores/auth.store';
import { Colors, Spacing } from '@/constants/theme';
import { useChatBadge } from '@/hooks/use-chat-badge';
import { usePushNotifications } from '@/hooks/use-push-notifications';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  useChatBadge();
  usePushNotifications();
  const { isAuthenticated, isCheckingAuth, authError, checkAuth, logout } = useAuthStore();
  useEffect(() => { void checkAuth(); }, [checkAuth]);
  useEffect(() => { if (!isCheckingAuth) void SplashScreen.hideAsync().catch(() => {}); }, [isCheckingAuth]);

  return (
    <View style={styles.root}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Protected guard={!isAuthenticated} redirectTo="/(tabs)"><Stack.Screen name="(auth)" /></Stack.Protected>
        {/* SDK 58 keeps guarded routes registered; '/' also matches the guarded tabs index. */}
        <Stack.Protected guard={isAuthenticated} redirectTo="/(auth)/login">
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="calendar/index" />
          <Stack.Screen name="calendar/event-modal" options={{ presentation: 'modal' }} />
          <Stack.Screen name="assistant/index" />
          <Stack.Screen name="chat/[id]" />
          <Stack.Screen name="chat/attachments/[id]" />
          <Stack.Screen name="google-auth" />
          <Stack.Screen name="tasks/[id]" />
          <Stack.Screen name="profile/edit" />
          <Stack.Screen name="profile/password" />
          <Stack.Screen name="employees/index" />
          <Stack.Screen name="employees/[id]" />
          <Stack.Screen name="lookup/index" />
          <Stack.Screen name="leads/index" />
          <Stack.Screen name="leads/create" />
          <Stack.Screen name="leads/[id]" />
          <Stack.Screen name="lookup/customers/[id]" />
          <Stack.Screen name="lookup/contracts/[id]" />
          <Stack.Screen name="attendance/history" />
          <Stack.Screen name="leave/index" />
          <Stack.Screen name="leave/create" />
          <Stack.Screen name="leave/approvals" />
          <Stack.Screen name="leave/allocations" />
          <Stack.Screen name="leave/[id]" />
        </Stack.Protected>
      </Stack>
      {(isCheckingAuth || (authError && !isAuthenticated)) && (
        <View style={styles.container}>
          {isCheckingAuth ? <ActivityIndicator size="large" color={Colors.light.primary} /> : (
            <>
              <Text style={styles.error}>{authError}</Text>
              <Pressable style={styles.retry} onPress={() => void checkAuth()} accessibilityRole="button"><Text style={styles.retryText}>Thử lại</Text></Pressable>
              <Pressable onPress={() => void logout()} accessibilityRole="button"><Text style={styles.error}>Đăng nhập lại</Text></Pressable>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.light.background, padding: Spacing.four, gap: Spacing.three },
  error: { color: Colors.light.text, textAlign: 'center' },
  retry: { backgroundColor: Colors.light.primary, padding: Spacing.three, borderRadius: Spacing.two },
  retryText: { color: Colors.light.onPrimary },
});
