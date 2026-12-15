import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import { AppState, Platform } from 'react-native';
import { DictationError, type DictationDriver } from '@/utils/dictation';

type SpeechModule = typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule;

function waitForForeground(): Promise<void> {
  if (AppState.currentState === 'active') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = (active: boolean) => {
      clearTimeout(timer); subscription.remove();
      if (active) resolve();
      else reject(new DictationError('Đã dừng nhập giọng nói vì ứng dụng chưa trở lại phía trước. Mở màn chat rồi bấm micro để thử lại.'));
    };
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') finish(true); });
    const timer = setTimeout(() => finish(false), 5_000);
    if (AppState.currentState === 'active') finish(true);
  });
}

export async function loadSpeechDriver(): Promise<DictationDriver> {
  let module: SpeechModule | null;
  const web = Platform.OS === 'web';
  if (web) {
    if (typeof window === 'undefined' || !window.isSecureContext) throw new DictationError('Mở trang bằng HTTPS hoặc localhost để sử dụng micro.');
    module = (await import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
  } else {
    // Importing the package entry on Expo Go/old APKs would throw at module load.
    module = isRunningInExpoGo() ? null : requireOptionalNativeModule<SpeechModule>('ExpoSpeechRecognition');
    if (!module) throw new DictationError('Nhập giọng nói cần bản APK hoặc Development Build mới có hỗ trợ micro. Expo Go và APK cũ vẫn có thể nhập tin nhắn bằng bàn phím.');
  }
  const speech = module;
  return {
    available: () => speech.isRecognitionAvailable(),
    permission: async () => {
      if (web) return { granted: true, canAskAgain: true };
      const current = await speech.getPermissionsAsync();
      if (current.granted || !current.canAskAgain || current.restricted) return current;
      // Android can pause the activity even when a permission is already granted.
      // Request only when needed, then wait for the permission activity to close.
      const permission = await speech.requestPermissionsAsync();
      if (permission.granted) await waitForForeground();
      return permission;
    },
    ready: async () => {
      if (web) return true;
      if (AppState.currentState !== 'active') throw new DictationError('Mở màn chat rồi bấm micro để nhập giọng nói.');
      return await speech.getStateAsync() === 'inactive';
    },
    subscribe: events => {
      const subscriptions = [
        speech.addListener('start', events.start),
        speech.addListener('result', event => events.result(event.results[0]?.transcript ?? '')),
        speech.addListener('error', event => events.error(event.error)),
        speech.addListener('end', events.end),
      ];
      return () => subscriptions.forEach(subscription => subscription.remove());
    },
    start: () => speech.start({ lang: 'vi-VN', interimResults: true, continuous: false, maxAlternatives: 1, recordingOptions: { persist: false } }),
    stop: () => speech.stop(),
    abort: () => new Promise<void>(resolve => {
      let finished = false;
      const finish = () => { if (finished) return; finished = true; clearTimeout(timer); subscription.remove(); resolve(); };
      const subscription = speech.addListener('end', finish);
      const timer = setTimeout(finish, 1_500);
      try { speech.abort(); } catch { finish(); }
    }),
  };
}
