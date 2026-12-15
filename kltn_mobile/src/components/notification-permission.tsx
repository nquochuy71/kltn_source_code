import { useCallback, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { ProfileButton, ProfileFeedback } from '@/components/profile-ui';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth.store';
import { refreshNativePushStatus, registerNativePush } from '@/services/push.service';
import { usePushStore } from '@/stores/push.store';
import { getAuthSessionVersion } from '@/utils/token-storage';

export function NotificationPermission({ errorsOnly = false }: { errorsOnly?: boolean }) {
  const theme = useTheme();
  const userId = useAuthStore(state => state.user?.id);
  const registration = usePushStore(state => state.registration);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const status = registration && registration.userId === userId && registration.version === getAuthSessionVersion() ? registration : null;
  const active = useRef(false), pending = useRef(false);
  useFocusEffect(useCallback(() => {
    active.current = true; const version = getAuthSessionVersion();
    const refresh = () => { if (userId) void refreshNativePushStatus(version, userId).catch(() => { /* Service publishes the error to the shared status. */ }); };
    refresh();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { active.current = false; subscription.remove(); };
  }, [userId]));
  const enable = async () => {
    if (!userId || pending.current) return;
    pending.current = true; setBusy(true); setError(''); const version = getAuthSessionVersion();
    try {
      const result = await registerNativePush(version, userId, true);
      if (!active.current || version !== getAuthSessionVersion()) return;
      if (result?.needsSettings) await Linking.openSettings();
    } catch {
      if (active.current && version === getAuthSessionVersion() && usePushStore.getState().registration?.status !== 'error') {
        setError('Không mở được cài đặt thông báo. Vui lòng mở Cài đặt trên điện thoại để kiểm tra quyền.');
      }
    }
    finally { pending.current = false; if (version === getAuthSessionVersion()) setBusy(false); }
  };
  if (!status || status.status === 'registered' || status.status === 'unsupported' || errorsOnly && !status.message) return null;
  const registering = busy || status.status === 'checking';
  const failed = status.status === 'error' || Boolean(status.message);
  return <View style={[styles.box, errorsOnly && styles.inline, { backgroundColor: theme.taskCategorySurface }]}>
    <Text accessibilityLiveRegion="polite" style={[styles.text, { color: failed ? theme.error : theme.text }]}>{status.message || (registering
      ? 'Đang kết nối thông báo trên thiết bị…' : status.status === 'idle' ? 'Đã cấp quyền nhưng chưa hoàn tất kết nối thông báo trên thiết bị.'
        : 'Thông báo trên thiết bị đang tắt. Bật để nhận đơn cần duyệt và kết quả xử lý.')}</Text>
    <ProfileButton title={failed || status.status === 'idle' ? 'Thử lại' : 'Bật thông báo'} secondary busy={registering} disabled={registering} onPress={() => { void enable(); }} />
    <ProfileFeedback message={error} error />
  </View>;
}
const styles = StyleSheet.create({ box: { margin: 12, padding: 12, borderRadius: 10, gap: 8 }, inline: { margin: 0 }, text: { fontSize: 13, lineHeight: 20 } });
