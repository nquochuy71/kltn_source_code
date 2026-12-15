import { apiClient } from './api-client';
import { ApiResponse, AuthTokens, UserProfile } from '@/utils/types';
import { saveAuthTokens, takeRefreshTokenAndClear, getAuthSessionVersion, AuthSessionChangedError } from '@/utils/token-storage';
import { stopNativePush } from './push.service';

export const authService = {
  async login(email: string, password: string): Promise<ApiResponse<{ tokens: AuthTokens; user: UserProfile }>> {
    const version = getAuthSessionVersion();
    const res = await apiClient.post<ApiResponse<{ tokens: AuthTokens; user: UserProfile }>>('/api/mobile/auth/login', {
      email,
      password,
    });
    if (res.data?.success && res.data.data?.tokens) {
      if (!await saveAuthTokens(res.data.data.tokens.accessToken, res.data.data.tokens.refreshToken, version)) throw new AuthSessionChangedError();
    }
    return res.data;
  },

  async getMe(): Promise<ApiResponse<UserProfile>> {
    const res = await apiClient.get<ApiResponse<UserProfile>>('/api/mobile/me');
    return res.data;
  },

  async logout(): Promise<void> {
    const refreshToken = await takeRefreshTokenAndClear();
    void stopNativePush(getAuthSessionVersion());
    try {
      if (refreshToken) await apiClient.post('/api/mobile/auth/logout', { refreshToken });
    } catch {
      // Bỏ qua lỗi mạng khi logout
    }
  },
};
