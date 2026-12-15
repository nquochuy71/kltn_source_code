import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { useDictation } from '@/hooks/use-dictation';

export function VoiceInputButton({ dictation, disabled = false }: { dictation: ReturnType<typeof useDictation>; disabled?: boolean }) {
  const theme = useTheme();
  const active = dictation.phase !== 'idle';
  const pending = dictation.phase === 'requesting' || dictation.phase === 'stopping';
  return <Pressable accessibilityRole="button" accessibilityLabel={active ? 'Dừng nhập giọng nói' : 'Nhập bằng giọng nói'}
    accessibilityHint={active ? 'Dừng micro và giữ lại chữ đã nhận dạng' : 'Nói tiếng Việt để điền chữ vào ô nhập'}
    accessibilityState={{ disabled, selected: active, busy: pending }} disabled={disabled} onPress={dictation.toggle}
    style={({ pressed }) => [styles.button, { backgroundColor: active ? theme.dangerSurface : pressed ? theme.backgroundSelected : 'transparent', opacity: disabled ? 0.45 : 1 }]}>
    {pending ? <ActivityIndicator size="small" color={theme.error} /> :
      <Ionicons name={active ? 'stop-outline' : 'mic-outline'} size={22} color={active ? theme.error : disabled ? theme.textSecondary : BrandColors.primary} />}
  </Pressable>;
}

const styles = StyleSheet.create({ button: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' } });
