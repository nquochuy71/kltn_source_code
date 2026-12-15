import { Alert, Platform } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { apiClient } from './api-client';
import { notificationData } from '@/utils/notifications';
import { getAuthSessionVersion, AuthSessionChangedError } from '@/utils/token-storage';
import type { ApiResponse } from '@/utils/types';
import { usePushStore } from '@/stores/push.store';

type NativeNotifications = typeof import('expo-notifications');
const installationKey = 'kltn_push_installation';
let modulePromise: Promise<NativeNotifications> | null = null;
let nativeOperations: Promise<unknown> = Promise.resolve();

export function supportsPushNotifications() {
  return Platform.OS !== 'web' && Device.isDevice && !isRunningInExpoGo();
}
export function nativeNotifications() {
  if (!modulePromise) modulePromise = import('expo-notifications').catch(error => { modulePromise = null; throw error; });
  return modulePromise;
}
function serialNative<T>(operation: () => Promise<T>) {
  const result = nativeOperations.then(operation);
  nativeOperations = result.catch(() => {});
  return result;
}
function assertSession(version: number) {
  if (version !== getAuthSessionVersion()) throw new AuthSessionChangedError();
}
async function installationId() {
  let id = await SecureStore.getItemAsync(installationKey);
  if (!id) { id = Crypto.randomUUID(); await SecureStore.setItemAsync(installationKey, id); }
  return id;
}
function sessionConfig(version: number) { return { timeout: 15_000, _authVersion: version }; }
const consentKey = (userId: string) => `kltn_push_consent_${userId}`;
const allowed = (permission: Awaited<ReturnType<NativeNotifications['getPermissionsAsync']>>, notifications: NativeNotifications) =>
  permission.granted || permission.ios?.status === notifications.IosAuthorizationStatus.PROVISIONAL;

export function reportNativePushFailure(version: number, userId: string,
  message = 'Chưa kết nối được thông báo trên thiết bị. Bạn có thể chưa nhận được thông báo khi ứng dụng đóng. Vui lòng thử lại.') {
  usePushStore.getState().update({ version, userId, status: 'error', message, needsSettings: false });
}

export async function refreshNativePushStatus(version: number, userId: string) {
  if (!supportsPushNotifications()) {
    usePushStore.getState().update({ version, userId, status: 'unsupported', message: null, needsSettings: false });
    return;
  }
  return serialNative(async () => {
    assertSession(version);
    const [choice, notifications] = await Promise.all([SecureStore.getItemAsync(consentKey(userId)), nativeNotifications()]);
    const permission = await notifications.getPermissionsAsync();
    assertSession(version);
    const previous = usePushStore.getState().registration;
    if (choice !== 'allowed' || !allowed(permission, notifications)) {
      usePushStore.getState().update({ version, userId, status: 'disabled', message: null, needsSettings: !permission.canAskAgain });
    } else if (!previous || previous.version !== version || previous.userId !== userId || ['disabled', 'unsupported'].includes(previous.status)) {
      usePushStore.getState().update({ version, userId, status: 'idle', message: null, needsSettings: false });
    }
  }).catch(error => {
    if (!(error instanceof AuthSessionChangedError)) reportNativePushFailure(version, userId);
    throw error;
  });
}

export async function registerNativePush(version: number, userId: string, explicit = false) {
  if (!supportsPushNotifications()) return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
  return serialNative(async () => {
    assertSession(version);
    const previous = usePushStore.getState().registration;
    usePushStore.getState().update({ version, userId, status: 'checking', needsSettings: false,
      message: previous?.version === version && previous.userId === userId ? previous.message : null });
    let failureMessage = 'Chưa kết nối được thông báo trên thiết bị. Bạn có thể chưa nhận được thông báo khi ứng dụng đóng. Vui lòng thử lại.';
    try {
      if (!projectId) {
        failureMessage = 'Ứng dụng chưa được cấu hình nhận thông báo trên thiết bị. Vui lòng liên hệ quản trị viên.';
        throw new Error(failureMessage);
      }
      const notifications = await nativeNotifications();
      let choice = await SecureStore.getItemAsync(consentKey(userId));
      let acceptedNow = false;
      assertSession(version);
      if (!choice || explicit && choice !== 'allowed') {
        const accept = await new Promise<boolean>(resolve => Alert.alert('Nhận thông báo từ KLTN ERP?',
          'Cho phép ứng dụng thông báo khi có đơn cần duyệt, kết quả xử lý và công việc mới. Bạn có thể bật lại trong màn Thông báo.',
          [{ text: 'Để sau', style: 'cancel', onPress: () => resolve(false) }, { text: 'Cho phép', onPress: () => resolve(true) }],
          { cancelable: false }));
        assertSession(version);
        acceptedNow = accept;
        choice = accept ? 'allowed' : 'declined';
        await SecureStore.setItemAsync(consentKey(userId), choice);
        assertSession(version);
      }
      const id = await installationId();
      assertSession(version);
      if (choice !== 'allowed') {
        await apiClient.delete('/api/mobile/notifications/devices', { ...sessionConfig(version), data: { installationId: id } });
        assertSession(version);
        usePushStore.getState().update({ version, userId, status: 'disabled', message: null, needsSettings: false });
        return { enabled: false, needsSettings: false };
      }
      // Omit sound for Android's system default; a string here names a bundled sound file.
      if (Platform.OS === 'android') await notifications.setNotificationChannelAsync('default', {
        name: 'Thông báo KLTN ERP', importance: notifications.AndroidImportance.HIGH,
        lockscreenVisibility: notifications.AndroidNotificationVisibility.PRIVATE,
      });
      let permission = await notifications.getPermissionsAsync();
      assertSession(version);
      if (permission.status === 'undetermined' || (explicit || acceptedNow) && !allowed(permission, notifications) && permission.canAskAgain) {
        permission = await notifications.requestPermissionsAsync();
      }
      assertSession(version);
      if (!allowed(permission, notifications)) {
        await apiClient.delete('/api/mobile/notifications/devices', { ...sessionConfig(version), data: { installationId: id } });
        assertSession(version);
        usePushStore.getState().update({ version, userId, status: 'disabled', message: null, needsSettings: !permission.canAskAgain });
        return { enabled: false, needsSettings: !permission.canAskAgain };
      }
      failureMessage = 'Chưa kết nối được dịch vụ thông báo trên thiết bị. Kiểm tra mạng và bấm Thử lại.';
      const token = (await new Promise<Awaited<ReturnType<NativeNotifications['getExpoPushTokenAsync']>>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Push token request timed out')), 30_000);
        Promise.resolve().then(() => notifications.getExpoPushTokenAsync({ projectId })).then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
      })).data;
      assertSession(version);
      failureMessage = 'Đã cấp quyền thông báo nhưng chưa đăng ký được với máy chủ. Bạn có thể chưa nhận được thông báo khi ứng dụng đóng. Bấm Thử lại.';
      const response = await apiClient.post<ApiResponse<{ registered: boolean }>>('/api/mobile/notifications/devices', {
        installationId: id, token, projectId, platform: Platform.OS,
      }, sessionConfig(version));
      assertSession(version);
      if (notificationData(response.data).registered !== true) throw new Error('Push registration was not acknowledged');
      usePushStore.getState().update({ version, userId, status: 'registered', message: null, needsSettings: false });
      return { enabled: true, needsSettings: false };
    } catch (error) {
      if (!(error instanceof AuthSessionChangedError)) reportNativePushFailure(version, userId, failureMessage);
      throw error;
    }
  });
}

export async function stopNativePush(version = getAuthSessionVersion()) {
  if (version === getAuthSessionVersion()) usePushStore.getState().reset();
  if (!supportsPushNotifications() || !modulePromise) return;
  await serialNative(async () => {
    if (version !== getAuthSessionVersion()) return;
    const notifications = await nativeNotifications();
    await notifications.dismissAllNotificationsAsync();
    notifications.clearLastNotificationResponse();
    await notifications.unregisterForNotificationsAsync();
  }).catch(() => {});
}
