import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { apiClient } from './api-client';
import { chatData } from '@/utils/chat';
import type { ApiResponse, GoogleConnectionStatus } from '@/utils/types';

export const googleService = {
  async getStatus(): Promise<ApiResponse<GoogleConnectionStatus>> {
    return (await apiClient.get('/api/mobile/integrations/google/status')).data;
  },
  async connect(conversationId: string) {
    const returnUri = Linking.createURL('google-auth', { queryParams: { conversationId } });
    const data = chatData((await apiClient.post<ApiResponse<{ authorizationUrl: string }>>(
      '/api/mobile/integrations/google/connect', { returnUri })).data);
    const authorization = new URL(data.authorizationUrl);
    if (authorization.protocol !== 'https:' || authorization.hostname !== 'accounts.google.com') throw new Error('Địa chỉ cấp quyền Google không hợp lệ.');
    if (Platform.OS === 'web') { window.location.assign(authorization.href); return null; }
    // The backend saves the connection before returning to the app; no Web login cookie is needed.
    const result = await WebBrowser.openAuthSessionAsync(authorization.href, returnUri);
    if (result.type !== 'success') return null;
    const returned = new URL(result.url), expected = new URL(returnUri);
    if (returned.protocol !== expected.protocol || returned.host !== expected.host || returned.pathname !== expected.pathname ||
      returned.searchParams.get('conversationId') !== conversationId) throw new Error('Kết quả cấp quyền Google không hợp lệ.');
    return { conversationId, google: returned.searchParams.get('google') || 'connection_error' };
  },
};
