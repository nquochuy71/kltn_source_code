import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, AppState, Linking } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { loadSpeechDriver } from '@/services/speech.service';
import { DictationSession, type DictationError } from '@/utils/dictation';

function showDictationError(error: DictationError) {
  Alert.alert('Nhập giọng nói', error.message, error.settings ? [
    { text: 'Đóng', style: 'cancel' },
    { text: 'Mở cài đặt', onPress: () => { void Linking.openSettings().catch(() => Alert.alert('Không thể mở cài đặt', 'Vui lòng mở cài đặt ứng dụng để cấp quyền micro.')); } },
  ] : undefined);
}

export function useDictation(value: string, onChange: (text: string) => void, enabled: boolean, maxLength = 2_000) {
  const valueRef = useRef(value);
  const [session] = useState(() => new DictationSession(loadSpeechDriver));
  const phase = useSyncExternalStore(session.subscribe, session.getSnapshot, () => 'idle' as const);
  useEffect(() => {
    session.bind({ value: () => valueRef.current, change: text => { valueRef.current = text; onChange(text); }, error: showDictationError, maxLength });
    return session.cancel;
  }, [session, onChange, maxLength]);
  useEffect(() => { valueRef.current = value; session.reconcile(); }, [session, value]);
  useEffect(() => { if (!enabled) session.cancel(); }, [session, enabled]);
  useFocusEffect(useCallback(() => () => session.cancel(), [session]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', session.handleAppState);
    return () => { subscription.remove(); session.cancel(); };
  }, [session]);
  const changeText = useCallback((text: string) => { session.cancel(); valueRef.current = text; onChange(text); }, [session, onChange]);
  const toggle = useCallback(() => {
    if (session.getSnapshot() !== 'idle') session.stop();
    else if (enabled && AppState.currentState !== 'background') void session.start();
  }, [session, enabled]);
  return { phase, toggle, cancel: session.cancel, changeText };
}
