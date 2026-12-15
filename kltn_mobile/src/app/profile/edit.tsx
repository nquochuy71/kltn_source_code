import React, { useState } from 'react';
import { router } from 'expo-router';
import { ProfileButton, ProfileFeedback, ProfileField, ProfileLoadState, ProfilePage, ProfileSection } from '@/components/profile-ui';
import { ProfileDateField } from '@/components/profile-date-field';
import { usePersonalProfile } from '@/hooks/use-personal-profile';
import { profileService } from '@/services/profile.service';
import { profileErrorMessage } from '@/utils/profile';
import type { PersonalProfile } from '@/utils/types';

export default function EditProfileScreen() {
  const { profile, loading, error, reload } = usePersonalProfile();
  return <ProfilePage title="Chỉnh sửa thông tin" back>
    {!profile ? <ProfileLoadState loading={loading} error={error} retry={() => { void reload(); }} /> :
      <ContactForm key={profile.id} initialProfile={profile} />}
  </ProfilePage>;
}

function ContactForm({ initialProfile }: { initialProfile: PersonalProfile }) {
  const [phone, setPhone] = useState(initialProfile.phone);
  const [birthday, setBirthday] = useState(initialProfile.birthday);
  const [address, setAddress] = useState(initialProfile.address);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);

  const save = async () => {
    if (saving) return;
    setSuccess(false);
    setSaving(true);
    setMessage('');
    try {
      const updated = await profileService.updateContact({ phone, birthday, address });
      setPhone(updated.phone);
      setBirthday(updated.birthday);
      setAddress(updated.address);
      setSuccess(true);
      setMessage('Đã lưu thông tin cá nhân.');
    } catch (cause) { setMessage(profileErrorMessage(cause, 'Không thể lưu thông tin. Kiểm tra kết nối và thử lại.')); }
    finally { setSaving(false); }
  };

  return <ProfileSection>
        <ProfileField testID="profile-phone" label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={20} editable={!saving} />
        <ProfileDateField testID="profile-birthday" label="Ngày sinh" value={birthday} onChange={setBirthday} disabled={saving} />
        <ProfileField testID="profile-address" label="Địa chỉ" value={address} onChangeText={setAddress} multiline maxLength={500} autoComplete="street-address" editable={!saving} />
        <ProfileFeedback message={message} error={!success} />
        <ProfileButton testID="profile-save" title="Lưu thay đổi" busy={saving} onPress={() => { void save(); }} />
        <ProfileButton title={success ? 'Quay lại hồ sơ' : 'Hủy'} secondary disabled={saving} onPress={() => router.back()} />
      </ProfileSection>;
}
