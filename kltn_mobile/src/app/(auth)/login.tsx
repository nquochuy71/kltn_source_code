import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppBrand } from '@/constants/branding';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth.store';

export default function LoginScreen() {
  const theme = useTheme();
  const passwordInput = useRef<TextInputInstance>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordHelp, setShowPasswordHelp] = useState(false);
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const login = useAuthStore(state => state.login);

  const handleLogin = async () => {
    if (submitting) return;
    if (!email.trim() || !password.trim()) {
      setErrorMessage('Vui lòng nhập đầy đủ email và mật khẩu');
      return;
    }
    setErrorMessage('');
    setSubmitting(true);
    try {
      const res = await login(email.trim(), password);
      if (!res.success) setErrorMessage(res.message || 'Đăng nhập không thành công');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <View style={styles.contentWrapper}>
            <View style={styles.brand}>
              <View style={[styles.logo, { backgroundColor: theme.brandSurface }]}>
                <Ionicons name={AppBrand.icon} size={40} color={BrandColors.primary} />
              </View>
              <Text style={[styles.brandName, { color: theme.text }]}>{AppBrand.name}</Text>
            </View>

            <View
              testID="login-card"
              style={[styles.form, { borderColor: theme.border, backgroundColor: theme.background }]}>
              <Text style={[styles.title, { color: theme.text }]}>Đăng nhập</Text>

              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.text }]}>Email</Text>
                <View style={[
                  styles.inputWrapper,
                  { borderColor: focusedField === 'email' ? BrandColors.primary : theme.border },
                ]}>
                  <TextInput
                    testID="login-email"
                    accessibilityLabel="Email"
                    style={[styles.input, { color: theme.text }]}
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="username"
                    keyboardType="email-address"
                    returnKeyType="next"
                    submitBehavior="submit"
                    onSubmitEditing={() => passwordInput.current?.focus()}
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField(null)}
                    editable={!submitting}
                  />
                </View>
              </View>

              <View style={styles.field}>
                <View style={styles.labelRow}>
                  <Text style={[styles.label, { color: theme.text }]}>Mật khẩu</Text>
                  <Pressable
                    testID="login-forgot-password"
                    accessibilityRole="button"
                    aria-expanded={showPasswordHelp}
                    accessibilityState={{ disabled: submitting }}
                    onPress={() => setShowPasswordHelp(value => !value)}
                    disabled={submitting}
                    style={styles.forgotPassword}>
                    <Text style={[styles.forgotPasswordText, { color: BrandColors.primary }]}>
                      Quên mật khẩu?
                    </Text>
                  </Pressable>
                </View>
                <View style={[
                  styles.inputWrapper,
                  { borderColor: focusedField === 'password' ? BrandColors.primary : theme.border },
                ]}>
                  <TextInput
                    ref={passwordInput}
                    testID="login-password"
                    accessibilityLabel="Mật khẩu"
                    style={[styles.input, { color: theme.text }]}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="current-password"
                    textContentType="password"
                    returnKeyType="go"
                    onSubmitEditing={handleLogin}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField(null)}
                    editable={!submitting}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    style={styles.passwordToggle}
                    onPress={() => setShowPassword(value => !value)}
                    disabled={submitting}>
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={theme.textSecondary}
                    />
                  </Pressable>
                </View>
                {showPasswordHelp ? (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[styles.helpText, { color: theme.textSecondary }]}>
                    Vui lòng liên hệ quản trị viên để được đặt lại mật khẩu.
                  </Text>
                ) : null}
              </View>

              {errorMessage ? (
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={[styles.error, { color: theme.error }]}>
                  {errorMessage}
                </Text>
              ) : null}

              <Pressable
                testID="login-submit"
                accessibilityRole="button"
                accessibilityLabel="Đăng nhập"
                accessibilityState={{ disabled: submitting, busy: submitting }}
                onPress={handleLogin}
                disabled={submitting}
                style={({ pressed }) => [
                  styles.button,
                  { backgroundColor: pressed ? BrandColors.primaryPressed : BrandColors.primary },
                  submitting && styles.buttonDisabled,
                ]}>
                {submitting ? (
                  <ActivityIndicator color={BrandColors.onPrimary} />
                ) : (
                  <Text style={styles.buttonText}>Đăng nhập</Text>
                )}
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  contentWrapper: { width: '100%', maxWidth: 400, gap: Spacing.five },
  brand: { alignItems: 'center', gap: Spacing.three },
  logo: {
    width: 80,
    height: 80,
    borderRadius: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: { fontSize: 28, fontWeight: '700' },
  form: {
    width: '100%',
    gap: Spacing.four,
    padding: Spacing.four,
    borderWidth: 1,
    borderRadius: Spacing.three,
  },
  title: { fontSize: 24, fontWeight: '700' },
  field: { gap: Spacing.two },
  label: { fontSize: 14, fontWeight: '500' },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: Spacing.two,
  },
  forgotPassword: { minHeight: 44, justifyContent: 'center' },
  forgotPasswordText: { fontSize: 14 },
  helpText: { fontSize: 14, lineHeight: 20 },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Spacing.two,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 48,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
    outlineWidth: 0,
  },
  passwordToggle: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: { fontSize: 14, lineHeight: 20 },
  button: {
    height: 48,
    borderRadius: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: BrandColors.onPrimary, fontSize: 16, fontWeight: '600' },
});
