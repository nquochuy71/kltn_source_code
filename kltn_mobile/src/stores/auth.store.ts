import { create } from 'zustand';
import { isAxiosError } from 'axios';
import type { UserProfile, ApiResponse } from '@/utils/types';
import { authService } from '@/services/auth.service';
import { refreshAuthSession } from '@/services/api-client';
import { getAccessToken, getRefreshToken, clearAuthTokens, getAuthSessionVersion } from '@/utils/token-storage';
import { onAuthExpired } from '@/utils/auth-events';

interface AuthState {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isCheckingAuth: boolean;
  authError: string | null;
  login: (email: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
}

const loggedOut = { user: null, isAuthenticated: false, isCheckingAuth: false, authError: null };

export const useAuthStore = create<AuthState>((set) => ({
  ...loggedOut,
  isCheckingAuth: true,
  checkAuth: async () => {
    const version = getAuthSessionVersion();
    set({ isCheckingAuth: true, authError: null });
    try {
      const [access, refresh] = await Promise.all([getAccessToken(), getRefreshToken()]);
      if (version !== getAuthSessionVersion()) return;
      if (!access && !refresh) { set(loggedOut); return; }
      if (!access) await refreshAuthSession();
      const res = await authService.getMe();
      if (version !== getAuthSessionVersion()) return;
      if (res.success && res.data) set({ user: res.data, isAuthenticated: true, isCheckingAuth: false, authError: null });
      else set({ isCheckingAuth: false, authError: 'Không thể tải thông tin tài khoản. Vui lòng thử lại.' });
    } catch {
      if (version !== getAuthSessionVersion()) return;
      set({ isCheckingAuth: false, authError: 'Không thể kết nối máy chủ. Kiểm tra mạng và thử lại.' });
    }
  },
  login: async (email, password) => {
    await clearAuthTokens();
    const version = getAuthSessionVersion();
    try {
      const res = await authService.login(email, password);
      if (version !== getAuthSessionVersion()) return { success: false, message: 'Phiên đăng nhập đã thay đổi' };
      if (res.success && res.data) {
        set({ user: res.data.user, isAuthenticated: true, authError: null });
        return { success: true };
      }
      return { success: false, message: res.error?.message || 'Đăng nhập không thành công' };
    } catch (error) {
      const response = isAxiosError<ApiResponse>(error) ? error.response?.data : undefined;
      return { success: false, message: response?.error?.message || 'Không thể đăng nhập. Kiểm tra kết nối và thử lại.' };
    }
  },
  logout: async () => { set(loggedOut); await authService.logout(); },
}));

// Keep API infrastructure independent of the store to avoid a circular import.
onAuthExpired(() => useAuthStore.setState(loggedOut));
