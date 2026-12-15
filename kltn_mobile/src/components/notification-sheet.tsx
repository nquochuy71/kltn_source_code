import React from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function NotificationSheet({ title, onClose, children, menu = false }: {
  title: string; onClose: () => void; children: React.ReactNode; menu?: boolean;
}) {
  const theme = useTheme();
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" onPress={onClose}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.text, opacity: menu ? 0.45 : 0.25 }]} />
      <SafeAreaView edges={['bottom', 'left', 'right']} style={[styles.sheet, menu && styles.menuSheet, { backgroundColor: theme.background, borderColor: theme.border }]}>
        {!menu ? <View style={[styles.heading, { borderBottomColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={onClose} style={styles.close}>
            <Ionicons name="close-outline" size={24} color={theme.textSecondary} />
          </Pressable>
        </View> : null}
        <ScrollView style={styles.scroll} contentContainerStyle={menu ? styles.menuContent : styles.content} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}

export function NotificationMenuAction({ title, icon, onPress, disabled = false, busy = false, divider = false }: {
  title: string; icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void;
  disabled?: boolean; busy?: boolean; divider?: boolean;
}) {
  const theme = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: disabled || busy, busy }}
    disabled={disabled || busy} onPress={onPress} style={({ pressed }) => [styles.menuAction, {
      backgroundColor: pressed ? theme.backgroundElement : theme.background,
      borderBottomColor: theme.backgroundElement, borderBottomWidth: divider ? StyleSheet.hairlineWidth : 0,
      opacity: disabled || busy ? 0.6 : 1,
    }]}>
    <View style={styles.menuIcon}>
      {busy ? <ActivityIndicator size="small" color={theme.textSecondary} /> : <Ionicons name={icon} size={20} color={theme.textSecondary} />}
    </View>
    <Text style={[styles.menuLabel, { color: theme.text }]}>{title}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { width: '100%', maxWidth: 480, maxHeight: '85%', borderWidth: 1, borderTopLeftRadius: Spacing.three, borderTopRightRadius: Spacing.three },
  menuSheet: { maxWidth: '100%', borderWidth: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, overflow: 'hidden' },
  heading: { flexDirection: 'row', alignItems: 'center', paddingLeft: Spacing.four, paddingRight: Spacing.two, borderBottomWidth: 1 },
  title: { flex: 1, fontSize: 18, fontWeight: '600' },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  content: { padding: Spacing.four, gap: Spacing.three },
  menuContent: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  menuAction: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 56, paddingVertical: Spacing.three },
  menuIcon: { width: 24, alignItems: 'center' },
  menuLabel: { flex: 1, fontSize: 14, lineHeight: 20 },
  scroll: { flexGrow: 0, flexShrink: 1 },
});
