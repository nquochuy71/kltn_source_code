import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || config.extra?.eas?.projectId;
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  const usesCleartextTraffic = process.env.EXPO_PUBLIC_API_BASE_URL?.startsWith('http://') ?? false;
  return {
    ...config,
    name: config.name || 'KLTN ERP', slug: config.slug || 'kltn_mobile',
    extra: { ...config.extra, ...(projectId ? { eas: { ...config.extra?.eas, projectId } } : {}) },
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
      ...config.updates,
      url: projectId ? `https://u.expo.dev/${projectId}` : undefined,
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
    },
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
    plugins: [
      ...(config.plugins || []),
      ['expo-speech-recognition', {
        microphonePermission: 'Ứng dụng cần micro để chuyển giọng nói thành văn bản trong tin nhắn.',
        speechRecognitionPermission: 'Ứng dụng cần nhận dạng giọng nói để nhập tin nhắn bằng tiếng Việt.',
      }],
      ['expo-build-properties', { android: { usesCleartextTraffic } }],
      ['expo-notifications', { defaultChannel: 'default', color: '#06923E' }],
    ],
  };
};
