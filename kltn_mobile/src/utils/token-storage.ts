import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const ACCESS_TOKEN_KEY = 'kltn_access_token';
const REFRESH_TOKEN_KEY = 'kltn_refresh_token';

let sessionVersion = 0;
let pendingWrites: Promise<void> = Promise.resolve();

export class AuthSessionChangedError extends Error {
  constructor() { super('Phiên đăng nhập đã thay đổi'); }
}

export function getAuthSessionVersion() { return sessionVersion; }

function serializeWrite<T>(write: () => Promise<T>): Promise<T> {
  const operation = pendingWrites.then(write);
  pendingWrites = operation.then(() => {}, () => {});
  return operation;
}

export async function getAccessToken(): Promise<string | null> {
  await pendingWrites;
  if (Platform.OS === 'web') {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  }
  return await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
}

export async function setAccessToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, token);
}

export async function getRefreshToken(): Promise<string | null> {
  await pendingWrites;
  if (Platform.OS === 'web') {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  }
  return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
}

export async function setRefreshToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(REFRESH_TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
}

export function saveAuthTokens(accessToken: string, refreshToken: string, expectedVersion = sessionVersion): Promise<boolean> {
  return serializeWrite(async () => {
    if (sessionVersion !== expectedVersion) return false;
    await setAccessToken(accessToken);
    await setRefreshToken(refreshToken);
    return sessionVersion === expectedVersion;
  });
}

async function removeTokens() {
    if (Platform.OS === 'web') {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      localStorage.removeItem(REFRESH_TOKEN_KEY);
      return;
    }
    const results = await Promise.allSettled([
      SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
      SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
    ]);
    const failed = results.find(result => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
}

export function clearAuthTokens(): Promise<void> {
  sessionVersion += 1;
  return serializeWrite(removeTokens);
}

export function takeRefreshTokenAndClear(): Promise<string | null> {
  // Advance synchronously before the first await, including when logout races refresh.
  sessionVersion += 1;
  return serializeWrite(async () => {
    const token = Platform.OS === 'web' ? localStorage.getItem(REFRESH_TOKEN_KEY) : await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
    await removeTokens();
    return token;
  });
}
