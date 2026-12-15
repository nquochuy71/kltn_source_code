import React, { useState } from 'react';
import { ProfileButton, ProfileFeedback, ProfileField, ProfilePage, ProfileSection } from '@/components/profile-ui';
import { profileService } from '@/services/profile.service';
import { profileErrorMessage } from '@/utils/profile';

export default function PasswordScreen() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);
  const save = async () => {
    if (saving) return;
    setSuccess(false);
    if (!currentPassword) { setMessage('Vui lòng nhập mật khẩu hiện tại.'); return; }
    if (newPassword.length < 8) { setMessage('Mật khẩu mới phải có ít nhất 8 ký tự.'); return; }
    if (newPassword !== confirmPassword) { setMessage('Mật khẩu xác nhận không khớp.'); return; }
    if (newPassword === currentPassword) { setMessage('Mật khẩu mới phải khác mật khẩu hiện tại.'); return; }
    setSaving(true);
    setMessage('');
    try {
      await profileService.changePassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      setSuccess(true);
      setMessage('Đã thay đổi mật khẩu.');
    } catch (cause) { setMessage(profileErrorMessage(cause, 'Không thể đổi mật khẩu. Kiểm tra kết nối và thử lại.')); }
    finally { setSaving(false); }
  };
  return <ProfilePage title="Đổi mật khẩu" back>
    <ProfileSection>
      <ProfileField testID="profile-current-password" label="Mật khẩu hiện tại" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" maxLength={128} editable={!saving} />
      <ProfileField testID="profile-new-password" label="Mật khẩu mới" value={newPassword} onChangeText={setNewPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password" maxLength={128} editable={!saving} />
      <ProfileField testID="profile-confirm-password" label="Xác nhận mật khẩu mới" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password" maxLength={128} editable={!saving} />
      <ProfileFeedback message={message} error={!success} />
      <ProfileButton testID="profile-password-save" title="Đổi mật khẩu" busy={saving} onPress={() => { void save(); }} />
    </ProfileSection>
  </ProfilePage>;
}
