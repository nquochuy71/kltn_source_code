import { create, isAxiosError, type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import {
  getAccessToken, getRefreshToken, saveAuthTokens, clearAuthTokens,
  getAuthSessionVersion, AuthSessionChangedError,
} from '@/utils/token-storage';
import { notifyAuthExpired } from '@/utils/auth-events';
import type { ApiResponse, AuthTokens } from '@/utils/types';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:3000';
const defaults = { baseURL: API_BASE_URL, timeout: 15000, headers: { 'Content-Type': 'application/json' } };
export const apiClient = create(defaults);
// Refresh bypasses the response interceptor and has the same bounded timeout.
const refreshClient = create(defaults);

type AuthRequest = InternalAxiosRequestConfig & { _retry?: boolean; _authVersion?: number; _authToken?: string | null };
let refreshFlight: { version: number; promise: Promise<string> } | null = null;

async function expireSession(version: number) {
  if (version !== getAuthSessionVersion()) return;
  notifyAuthExpired();
  await clearAuthTokens();
}

export function refreshAuthSession(): Promise<string> {
  const version = getAuthSessionVersion();
  if (refreshFlight?.version === version) return refreshFlight.promise;
  const promise = (async () => {
    const refreshToken = await getRefreshToken();
    if (version !== getAuthSessionVersion()) throw new AuthSessionChangedError();
    if (!refreshToken) {
      await expireSession(version);
      throw new AuthSessionChangedError();
    }
    try {
      const res = await refreshClient.post<ApiResponse<AuthTokens>>('/api/mobile/auth/refresh', { refreshToken });
      if (!res.data.success || !res.data.data?.accessToken) {
        await expireSession(version);
        throw new AuthSessionChangedError();
      }
      const tokens = res.data.data;
      if (!await saveAuthTokens(tokens.accessToken, tokens.refreshToken || refreshToken, version)) throw new AuthSessionChangedError();
      return tokens.accessToken;
    } catch (error) {
      // A timeout/offline/5xx response does not prove the session is invalid.
      if (isAxiosError(error) && (error.response?.status === 401 || error.response?.status === 403)) await expireSession(version);
      throw error;
    }
  })();
  refreshFlight = { version, promise };
  void promise.finally(() => { if (refreshFlight?.promise === promise) refreshFlight = null; }).catch(() => {});
  return promise;
}

apiClient.interceptors.request.use(async (config: AuthRequest) => {
  if (config.url?.includes('/api/mobile/auth/')) return config;
  const version = getAuthSessionVersion();
  if (config._authVersion !== undefined && config._authVersion !== version) throw new AuthSessionChangedError();
  const token = await getAccessToken();
  if (version !== getAuthSessionVersion()) throw new AuthSessionChangedError();
  config._authVersion = version;
  config._authToken = token;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  else delete config.headers.Authorization;
  return config;
});

apiClient.interceptors.response.use(
  response => {
    const config = response.config as AuthRequest;
    if (config._authVersion !== undefined && config._authVersion !== getAuthSessionVersion()) throw new AuthSessionChangedError();
    return response;
  },
  async (error: AxiosError<ApiResponse>) => {
    const original = error.config as AuthRequest | undefined;
    if (!original || error.response?.status !== 401 || original.url?.includes('/api/mobile/auth/')) throw error;
    const version = original._authVersion;
    if (version === undefined || version !== getAuthSessionVersion()) throw new AuthSessionChangedError();
    if (original._retry) { await expireSession(version); throw error; }
    original._retry = true;
    const currentToken = await getAccessToken();
    if (version !== getAuthSessionVersion()) throw new AuthSessionChangedError();
    // A late 401 can arrive after another request already refreshed the credential.
    if (!currentToken || currentToken === original._authToken) await refreshAuthSession();
    if (version !== getAuthSessionVersion()) throw new AuthSessionChangedError();
    return apiClient(original);
  },
);
