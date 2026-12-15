import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { profileService } from '@/services/profile.service';
import { profileErrorMessage } from '@/utils/profile';
import type { PersonalProfile } from '@/utils/types';

export function usePersonalProfile() {
  const [profile, setProfile] = useState<PersonalProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);
  const reload = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError('');
    try {
      const data = await profileService.getProfile();
      if (current === request.current) setProfile(data);
    } catch (cause) {
      if (current === request.current) setError(profileErrorMessage(cause, 'Không thể tải hồ sơ. Kiểm tra kết nối và thử lại.'));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => {
    void reload();
    return () => { request.current += 1; };
  }, [reload]));
  return { profile, loading, error, reload };
}
