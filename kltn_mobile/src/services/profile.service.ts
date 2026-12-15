import { Platform } from 'react-native';
import type { ImagePickerAsset } from 'expo-image-picker';
import { apiClient } from './api-client';
import type { ApiResponse, PersonalProfile, ProfileContactInput, ProfilePasswordInput } from '@/utils/types';

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function dataOf<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data === undefined) {
    throw new Error(response.error?.message || 'Không thể xử lý hồ sơ. Vui lòng thử lại.');
  }
  return response.data;
}

export const profileService = {
  async getProfile(): Promise<PersonalProfile> {
    const response = await apiClient.get<ApiResponse<PersonalProfile>>('/api/mobile/me/profile');
    return dataOf(response.data);
  },
  async updateContact(input: ProfileContactInput): Promise<PersonalProfile> {
    const response = await apiClient.patch<ApiResponse<PersonalProfile>>('/api/mobile/me/profile', input);
    return dataOf(response.data);
  },
  async changePassword(input: ProfilePasswordInput): Promise<void> {
    const response = await apiClient.post<ApiResponse<null>>('/api/mobile/me/password', input);
    dataOf(response.data);
  },
  async getAvatar(): Promise<string> {
    const response = await apiClient.get<ApiResponse<{ dataUrl: string }>>('/api/mobile/me/avatar');
    return dataOf(response.data).dataUrl;
  },
  async updateAvatar(asset: ImagePickerAsset): Promise<void> {
    const extension = asset.uri.split(/[?#]/)[0].split('.').pop()?.toLowerCase();
    const mimeType = asset.mimeType || asset.file?.type ||
      ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[extension || '']);
    if (!mimeType || !AVATAR_TYPES.includes(mimeType.toLowerCase())) {
      throw new Error('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.');
    }
    if ((asset.fileSize ?? asset.file?.size ?? 0) > AVATAR_MAX_BYTES) {
      throw new Error('Ảnh đại diện không được vượt quá 2 MB.');
    }
    const form = new FormData();
    if (Platform.OS === 'web') {
      if (!asset.file) throw new Error('Không thể đọc ảnh đã chọn. Vui lòng chọn lại.');
      form.append('avatar', asset.file);
    } else {
      form.append('avatar', {
        uri: asset.uri,
        name: asset.fileName || `avatar.${mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1]}`,
        type: mimeType,
      } as unknown as Blob);
    }
    const response = await apiClient.post<ApiResponse<{ avatarUrl: string }>>('/api/mobile/me/avatar', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    dataOf(response.data);
  },
};
