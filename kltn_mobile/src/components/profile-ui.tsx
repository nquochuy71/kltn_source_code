import React, { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, type TextInputProps, type ScrollViewInstance, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BrandColors, ScreenLayout, Spacing, TextStyles } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function ProfilePage({ title, back = false, children, refreshing = false, onRefresh, scrollRef, edgeToEdge = false, compactHeader = true, icon, footer }: {
  title: string; back?: boolean; children: React.ReactNode; refreshing?: boolean; onRefresh?: () => void;
  scrollRef?: React.Ref<ScrollViewInstance>; edgeToEdge?: boolean; compactHeader?: boolean;
  icon?: ProfileIcon; footer?: React.ReactNode;
}) {
  const theme = useTheme();
  const heading = <View style={[styles.heading, edgeToEdge && styles.insetHeading, compactHeader && styles.compactHeading, compactHeader && !back && styles.rootHeading,
    compactHeader && { borderBottomColor: theme.border }]}>
    {back ? <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={[styles.back, compactHeader && styles.compactBack]} onPress={() => router.back()}>
      <Ionicons name={compactHeader ? 'arrow-back' : 'chevron-back'} size={compactHeader ? 21 : 24} color={theme.text} />
    </Pressable> : null}
    {icon && <Ionicons name={icon} size={18} color={BrandColors.primary} />}
    <Text accessibilityRole="header" style={[styles.title, compactHeader && styles.compactTitle, { color: theme.text }]}>{title}</Text>
  </View>;
  return (
    <SafeAreaView edges={back ? ['top', 'bottom', 'left', 'right'] : ['top', 'left', 'right']}
      style={[styles.fill, { backgroundColor: theme.background }]}>
      {compactHeader ? heading : null}
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" style={compactHeader && { backgroundColor: theme.attendanceSurface }}
          contentContainerStyle={[styles.scroll, compactHeader && styles.compactScroll, edgeToEdge && styles.edgeToEdgeScroll]}
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BrandColors.primary} /> : undefined}>
          <View style={[styles.content, compactHeader && styles.compactContent, edgeToEdge && styles.edgeToEdgeContent]}>
            {!compactHeader ? heading : null}
            {children}
          </View>
        </ScrollView>
        {footer && <View style={[styles.footer, { backgroundColor: theme.background, borderTopColor: theme.attendanceBorder }]}>{footer}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type ProfileIcon = React.ComponentProps<typeof Ionicons>['name'];

export function ProfileSection({ title, icon, divided = false, children }: {
  title?: string; icon?: ProfileIcon; divided?: boolean; children: React.ReactNode;
}) {
  const theme = useTheme();
  const rows = divided ? React.Children.toArray(children) : [];
  return <View style={[styles.card, divided && styles.dividedCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
    {title ? <View style={[
      styles.sectionHeader,
      divided && styles.dividedHeader,
      { borderBottomColor: theme.border },
    ]}>
      {icon ? <Ionicons name={icon} size={18} color={BrandColors.primary} accessible={false} /> : null}
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.text }]}>{title}</Text>
    </View> : null}
    {divided ? rows.map((child, index) => <View key={index} style={[
      styles.dividedRow,
      index === rows.length - 1 ? styles.lastRow : { borderBottomWidth: 1, borderBottomColor: theme.backgroundElement },
    ]}>{child}</View>) : children}
  </View>;
}

export function ProfileInfo({ label, value, icon }: { label: string; value?: string; icon?: ProfileIcon }) {
  const theme = useTheme();
  return <View style={styles.info}>
    <View style={styles.infoLabel}>
      {icon ? <Ionicons name={icon} size={16} color={theme.textSecondary} accessible={false} /> : null}
      <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
    </View>
    <Text selectable style={[styles.value, { color: theme.text }]}>{value || 'Chưa cập nhật'}</Text>
  </View>;
}

export function ProfileButton({ title, onPress, busy = false, secondary = false, danger = false, disabled = false, testID }: {
  title: string; onPress: () => void; busy?: boolean; secondary?: boolean; danger?: boolean; disabled?: boolean; testID?: string;
}) {
  const theme = useTheme();
  const foreground = danger ? theme.error : secondary ? theme.text : BrandColors.onPrimary;
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={title}
    accessibilityState={{ busy, disabled: busy || disabled }} disabled={busy || disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, {
      borderColor: secondary || danger ? theme.border : BrandColors.primary,
      backgroundColor: secondary || danger ? theme.background : pressed ? BrandColors.primaryPressed : BrandColors.primary,
      opacity: busy || disabled ? 0.6 : pressed ? 0.85 : 1,
    }]}>
    {busy ? <ActivityIndicator color={foreground} /> : <Text style={[styles.buttonText, { color: foreground }]}>{title}</Text>}
  </Pressable>;
}

export function ProfileField({ label, secureTextEntry, ...props }: TextInputProps & { label: string }) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  return <View style={styles.field}>
    <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
    <View style={[styles.inputWrapper, { borderColor: focused ? BrandColors.primary : theme.border }]}>
      <TextInput {...props} accessibilityLabel={label} secureTextEntry={secureTextEntry && !showPassword}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} placeholderTextColor={theme.textSecondary}
        style={[styles.input, props.multiline && styles.multiline, { color: theme.text }]}/>
      {secureTextEntry ? <Pressable accessibilityRole="button" accessibilityLabel={`${showPassword ? 'Ẩn' : 'Hiện'} ${label.toLowerCase()}`}
        disabled={props.editable === false} style={styles.back} onPress={() => setShowPassword(current => !current)}>
        <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.textSecondary}/>
      </Pressable> : null}
    </View>
  </View>;
}

export function ProfileFeedback({ message, error = false }: { message: string; error?: boolean }) {
  const theme = useTheme();
  return message ? <Text accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite"
    style={[styles.feedback, { color: error ? theme.error : theme.textSecondary }]}>{message}</Text> : null;
}

export function ProfileLoadState({ loading, error, retry }: { loading: boolean; error: string; retry: () => void }) {
  return loading ? <ActivityIndicator accessibilityLabel="Đang tải hồ sơ" color={BrandColors.primary} /> :
    <ProfileSection><ProfileFeedback message={error || 'Chưa có thông tin hồ sơ.'} error={Boolean(error)} />
      <ProfileButton title="Thử lại" onPress={retry} secondary /></ProfileSection>;
}

const styles = StyleSheet.create({
  footer: { padding: ScreenLayout.padding, borderTopWidth: 1 },
  fill: { flex: 1 },
  scroll: { flexGrow: 1, padding: Spacing.four, paddingBottom: Spacing.five, alignItems: 'center' },
  content: { width: '100%', maxWidth: 480, gap: Spacing.four },
  compactScroll: { padding: ScreenLayout.padding, paddingBottom: ScreenLayout.padding * 2 },
  compactContent: { maxWidth: ScreenLayout.maxWidth, gap: ScreenLayout.gap },
  edgeToEdgeScroll: { paddingHorizontal: 0 },
  edgeToEdgeContent: { maxWidth: '100%' },
  insetHeading: { paddingHorizontal: Spacing.four },
  heading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  title: { flex: 1, fontSize: 24, fontWeight: '700' },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  compactHeading: { minHeight: ScreenLayout.headerHeight, paddingHorizontal: 6, borderBottomWidth: 1, gap: 4 },
  rootHeading: { paddingHorizontal: ScreenLayout.padding },
  compactBack: { height: 44 },
  compactTitle: TextStyles.screenTitle,
  card: { borderWidth: 1, borderRadius: ScreenLayout.gap, padding: ScreenLayout.cardPadding, gap: ScreenLayout.gap },
  dividedCard: { gap: 0 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dividedHeader: { borderBottomWidth: 1, marginHorizontal: -ScreenLayout.cardPadding, paddingHorizontal: ScreenLayout.cardPadding, paddingBottom: ScreenLayout.gap },
  dividedRow: { paddingVertical: Spacing.two },
  lastRow: { paddingBottom: 0 },
  sectionTitle: { flexShrink: 1, ...TextStyles.sectionTitle },
  info: { gap: Spacing.one },
  infoLabel: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  label: TextStyles.label,
  value: TextStyles.body,
  button: { minHeight: ScreenLayout.controlHeight, borderWidth: 1, borderRadius: 7, paddingHorizontal: ScreenLayout.padding, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  buttonText: { ...TextStyles.button, textAlign: 'center' },
  field: { gap: Spacing.two },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: Spacing.two },
  input: { flex: 1, minWidth: 0, minHeight: ScreenLayout.controlHeight, ...TextStyles.body, paddingHorizontal: ScreenLayout.padding, paddingVertical: Spacing.two, outlineWidth: 0 },
  multiline: { height: 104, textAlignVertical: 'top', paddingVertical: Spacing.three },
  feedback: TextStyles.body,
});
