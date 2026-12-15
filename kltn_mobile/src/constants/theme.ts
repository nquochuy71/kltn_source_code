/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import { Platform } from 'react-native';

// Fixed coffee brand from kltn_web/src/lib/theme-presets.ts.
export const BrandColors = {
  primary: '#6F4E37',
  primaryPressed: '#5C402D',
  onPrimary: '#ffffff',
} as const;

export const DangerColors = {
  background: '#b91c1c',
  foreground: '#ffffff',
} as const;

export const Colors = {
  light: {
    modalBackdrop: 'rgba(0, 0, 0, 0.45)',
    text: '#000000',
    background: '#ffffff',
    backgroundElement: '#F0F0F3',
    attendanceSurface: '#f7f8fc',
    attendanceBorder: '#edf0f5',
    backgroundSelected: '#E0E1E6',
    textSecondary: '#60646C',
    brandSurface: '#F8F5F2',
    shortcutIconSurface: '#DEE9FC',
    shortcutIcon: '#616D7C',
    pressedCardSurface: '#EAF1FB',
    pressedCardBorder: '#B8CBE8',
    taskCategorySurface: '#E7F1FF',
    taskCategoryText: '#396194',
    taskProgressTrack: '#DDE7F7',
    taskReviewBorder: '#C8DACB',
    notificationReadSurface: '#fafbfe',
    notificationHeading: '#24456C',
    fileSpreadsheet: '#059669',
    unreadBadge: '#ef4444',
    onUnreadBadge: '#ffffff',
    warning: '#b45309',
    success: '#166534',
    successSurface: '#ecfdf3',
    warningSurface: '#fff7ed',
    calendarLeave: '#806000',
    calendarLeaveSurface: '#fff8df',
    dangerSurface: '#fff1f2',
    dangerBorder: '#fecdd3',
    dangerIconSurface: '#ffe4e6',
    remote: '#6d28d9',
    border: '#d4d4d8',
    error: '#b91c1c',
    primary: '#6F4E37',
    onPrimary: '#ffffff',
  },
  dark: {
    modalBackdrop: 'rgba(0, 0, 0, 0.7)',
    text: '#ffffff',
    background: '#000000',
    backgroundElement: '#212225',
    attendanceSurface: '#171b24',
    attendanceBorder: '#2e3542',
    backgroundSelected: '#2E3135',
    textSecondary: '#B0B4BA',
    brandSurface: '#231710',
    shortcutIconSurface: '#DEE9FC',
    shortcutIcon: '#616D7C',
    pressedCardSurface: '#243248',
    pressedCardBorder: '#4A5F7A',
    taskCategorySurface: '#20344C',
    taskCategoryText: '#A9C9F5',
    taskProgressTrack: '#34465E',
    taskReviewBorder: '#426149',
    notificationReadSurface: '#1b212b',
    notificationHeading: '#B7CEEF',
    fileSpreadsheet: '#34d399',
    unreadBadge: '#ef4444',
    onUnreadBadge: '#ffffff',
    warning: '#fbbf24',
    success: '#86efac',
    successSurface: '#142c20',
    warningSurface: '#3b2f1b',
    calendarLeave: '#f5d57d',
    calendarLeaveSurface: '#352c16',
    dangerSurface: '#3b171d',
    dangerBorder: '#78333f',
    dangerIconSurface: '#58222e',
    remote: '#c4b5fd',
    border: '#334155',
    error: '#f87171',
    primary: '#38bdf8',
    onPrimary: '#000000',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const ScreenLayout = {
  padding: 12,
  gap: 12,
  maxWidth: 520,
  headerHeight: 54,
  cardPadding: 14,
  controlHeight: 44,
} as const;

export const TextStyles = {
  screenTitle: { fontSize: 17, lineHeight: 24, fontWeight: '700' },
  sectionTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
  body: { fontSize: 13, lineHeight: 20 },
  label: { fontSize: 13, lineHeight: 19, fontWeight: '500' },
  button: { fontSize: 13, lineHeight: 20, fontWeight: '700' },
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
