import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProfileButton } from '@/components/profile-ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function AttendanceNotice({ message, onClose }: { message: string; onClose: () => void }) {
  const theme = useTheme();
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <SafeAreaView style={styles.container}>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" onPress={onClose}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.text, opacity: 0.35 }]} />
      <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Thông báo</Text>
        <ScrollView style={styles.scroll}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[styles.message, { color: theme.text }]}>{message}</Text>
        </ScrollView>
        <ProfileButton title="Đã hiểu" onPress={onClose} />
      </View>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  dialog: { width: '100%', maxWidth: 400, maxHeight: '80%', padding: Spacing.four, gap: Spacing.three,
    borderWidth: 1, borderRadius: Spacing.three },
  title: { fontSize: 18, fontWeight: '600' },
  message: { fontSize: 16, lineHeight: 24 },
  scroll: { flexGrow: 0, flexShrink: 1 },
});
