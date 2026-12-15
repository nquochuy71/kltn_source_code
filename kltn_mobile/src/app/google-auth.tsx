import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ProfileButton } from '@/components/profile-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { googleService } from '@/services/google.service';
import { chatData, chatError } from '@/utils/chat';
import { getAuthSessionVersion } from '@/utils/token-storage';

WebBrowser.maybeCompleteAuthSession();
const resultMessages: Record<string, string> = {
  missing_permissions: 'Bạn chưa tích chọn quyền Google Meet. Hãy quay lại hội thoại và cấp quyền lại.',
  cancelled: 'Bạn đã hủy cấp quyền Google.', expired: 'Phiên cấp quyền đã hết hạn. Hãy thử lại.',
  invalid_session: 'Phiên đăng nhập đã thay đổi. Hãy thử cấp quyền lại trong ứng dụng.',
};

export default function GoogleAuthReturnScreen() {
  const { google, conversationId } = useLocalSearchParams<{ google?: string; conversationId?: string }>();
  const theme = useTheme();
  const [error, setError] = useState('');
  const visibleError = google === 'connected' ? error : resultMessages[google || ''] || 'Không thể hoàn tất cấp quyền Google. Vui lòng thử lại.';
  const goBack = () => {
    if (typeof conversationId === 'string' && /^[a-zA-Z0-9_-]{1,191}$/.test(conversationId)) {
      router.dismissTo({ pathname: '/chat/[id]', params: { id: conversationId } });
    } else router.replace('/(tabs)/chat');
  };
  useEffect(() => {
    let active = true;
    const version = getAuthSessionVersion();
    const valid = () => active && version === getAuthSessionVersion();
    if (google !== 'connected') return;
    void googleService.getStatus().then(chatData).then(status => {
      if (!valid()) return;
      if (!status.connected) { setError('Quyền Google Meet chưa được lưu cho tài khoản đang đăng nhập. Vui lòng thử lại.'); return; }
      if (typeof conversationId === 'string' && /^[a-zA-Z0-9_-]{1,191}$/.test(conversationId)) {
        router.dismissTo({ pathname: '/chat/[id]', params: { id: conversationId } });
      } else router.replace('/(tabs)/chat');
      Alert.alert('Đã cấp quyền Google Meet', 'Bạn có thể bấm gọi để tạo cuộc họp.');
    }).catch(reason => { if (valid()) setError(chatError(reason)); });
    return () => { active = false; };
  }, [google, conversationId]);
  return <View style={[styles.container, { backgroundColor: theme.background }]}>
    {visibleError ? <><Text style={[styles.text, { color: theme.error }]}>{visibleError}</Text><ProfileButton title="Quay lại Chat" onPress={goBack} /></> :
      <><ActivityIndicator color={BrandColors.primary} /><Text style={[styles.text, { color: theme.textSecondary }]}>Đang xác nhận quyền Google Meet...</Text></>}
  </View>;
}
const styles = StyleSheet.create({ container: { flex: 1, justifyContent: 'center', padding: Spacing.four, gap: Spacing.three },
  text: { textAlign: 'center', fontSize: 14, lineHeight: 21 } });
