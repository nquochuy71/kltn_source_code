import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { ProfileButton, ProfileFeedback, ProfileLoadState, ProfilePage } from '@/components/profile-ui';
import { ProfileOverviewAction, ProfileOverviewRow, ProfileSummaryCard, ProfileSummarySkeleton } from '@/components/profile-overview-ui';
import { BrandColors, Spacing, TextStyles } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { usePersonalProfile } from '@/hooks/use-personal-profile';
import { profileService } from '@/services/profile.service';
import { useAuthStore } from '@/stores/auth.store';
import { CONTRACT_LABELS, displayProfileDate, EMPLOYMENT_LABELS, profileErrorMessage } from '@/utils/profile';

export default function ProfileScreen() {
  const theme = useTheme();
  const [tab, setTab] = useState<'personal' | 'work'>('personal');
  const logout = useAuthStore(state => state.logout);
  const { profile, loading, error, reload } = usePersonalProfile();
  const [avatarResult, setAvatarResult] = useState<{ version: string; dataUrl: string | null; error: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [avatarMessage, setAvatarMessage] = useState('');
  const [avatarRetry, setAvatarRetry] = useState(0);
  const avatarVersion = profile?.avatarUrl;
  const avatar = avatarResult?.version === avatarVersion ? avatarResult : null;

  useFocusEffect(useCallback(() => { setTab('personal'); }, []));

  useEffect(() => {
    let active = true;
    if (avatarVersion) {
      void profileService.getAvatar().then(value => {
        if (active) setAvatarResult({ version: avatarVersion, dataUrl: value, error: '' });
      }).catch(cause => {
        if (active) setAvatarResult({ version: avatarVersion, dataUrl: null, error: profileErrorMessage(cause, 'Không thể tải ảnh đại diện.') });
      });
    }
    return () => { active = false; };
  }, [avatarVersion, avatarRetry]);

  const changeAvatar = async () => {
    if (uploading) return;
    setAvatarError('');
    setAvatarMessage('');
    try {
      const selection = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
      if (selection.canceled || !selection.assets[0]) return;
      setUploading(true);
      await profileService.updateAvatar(selection.assets[0]);
      setAvatarMessage('Đã cập nhật ảnh đại diện.');
      await reload();
    } catch (cause) {
      setAvatarError(profileErrorMessage(cause, 'Không thể cập nhật ảnh. Kiểm tra kết nối và quyền truy cập ảnh.'));
    } finally { setUploading(false); }
  };

  const confirmLogout = () => {
    if (Platform.OS === 'web') {
      if (globalThis.confirm('Bạn có muốn đăng xuất?')) void logout();
    } else {
      Alert.alert('Đăng xuất', 'Bạn có muốn đăng xuất?', [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Đăng xuất', style: 'destructive', onPress: () => { void logout(); } },
      ]);
    }
  };

  return <ProfilePage title="Hồ sơ cá nhân" refreshing={loading && Boolean(profile)} onRefresh={() => { void reload(); }}>
    {!profile ? loading ? <ProfileSummarySkeleton /> : <ProfileLoadState loading={false} error={error} retry={() => { void reload(); }} /> : <>
      <ProfileFeedback message={error} error />
        <ProfileSummaryCard name={profile.name} position={profile.positionName} department={profile.departmentName}
          contract={CONTRACT_LABELS[profile.contractType] || profile.contractType} code={profile.code}
          hireDate={displayProfileDate(profile.hireDate)}
          avatar={<Pressable testID="profile-avatar" accessibilityRole="button" accessibilityLabel="Đổi ảnh đại diện"
              accessibilityState={{ disabled: uploading, busy: uploading }}
              disabled={uploading} onPress={() => { void changeAvatar(); }}
              style={({ pressed }) => [styles.avatarButton, { borderColor: theme.brandSurface, opacity: pressed ? 0.7 : 1 }]}>
              <View style={[styles.avatar, { backgroundColor: theme.brandSurface }]}>
                {uploading ? <ActivityIndicator color={BrandColors.primary} /> : avatar?.dataUrl ?
                  <Image source={{ uri: avatar.dataUrl }} style={styles.avatar} accessibilityLabel={`Ảnh đại diện ${profile.name}`}
                    onError={() => setAvatarResult({ version: profile.avatarUrl!, dataUrl: null, error: 'Không thể hiển thị ảnh đại diện.' })} /> :
                  <Ionicons name="person-outline" size={38} color={BrandColors.primary} />}
              </View>
              <View style={[styles.avatarCamera, { backgroundColor: BrandColors.primary, borderColor: theme.background }]}>
                <Ionicons name="camera-outline" size={13} color={BrandColors.onPrimary} accessible={false} />
              </View>
            </Pressable>}>
          <ProfileFeedback message={avatarError || avatar?.error || avatarMessage} error={Boolean(avatarError || avatar?.error)} />
          {(avatarError || avatar?.error) && profile.avatarUrl ? <ProfileButton title="Tải lại ảnh" secondary onPress={() => { setAvatarError(''); setAvatarRetry(value => value + 1); }} /> : null}
          <View style={[styles.tabs, { borderBottomColor: theme.border }]}>
            {([{ id: 'personal', label: 'Thông tin cá nhân' }, { id: 'work', label: 'Hợp đồng & vị trí' }] as const).map(item =>
              <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: tab === item.id }} onPress={() => setTab(item.id)}
                style={({ pressed }) => [styles.tab, { borderBottomColor: tab === item.id ? BrandColors.primary : 'transparent', backgroundColor: tab === item.id ? theme.brandSurface : pressed ? theme.backgroundElement : theme.background }]}>
                <Text style={[styles.tabLabel, { color: tab === item.id ? BrandColors.primary : theme.textSecondary }]}>{item.label}</Text>
              </Pressable>)}
          </View>
          <View>
            {tab === 'personal' ? <>
              <Pressable accessibilityRole="button" accessibilityLabel="Chỉnh sửa thông tin cá nhân" onPress={() => router.push('/profile/edit')}
                style={({ pressed }) => [styles.editButton, { opacity: pressed ? 0.65 : 1 }]}>
                <Ionicons name="create-outline" size={18} color={BrandColors.primary} />
                <Text style={[styles.editLabel, { color: BrandColors.primary }]}>Chỉnh sửa</Text>
              </Pressable>
              <ProfileOverviewRow label="Email" value={profile.email} icon="mail-outline" />
              <ProfileOverviewRow label="Số điện thoại" value={profile.phone} icon="call-outline" />
              <ProfileOverviewRow label="Ngày sinh" value={displayProfileDate(profile.birthday)} icon="gift-outline" />
              <ProfileOverviewRow label="Địa chỉ" value={profile.address} icon="location-outline" />
            </> : <>
              <ProfileOverviewRow label="Phòng ban" value={profile.departmentName} />
              <ProfileOverviewRow label="Vị trí" value={profile.positionName} />
              <ProfileOverviewRow label="Quản lý trực tiếp" value={profile.supervisorName} placeholder="Chưa thiết lập" />
              <ProfileOverviewRow label="Người duyệt được chỉ định" value={profile.leaveApproverName} />
              <View style={[styles.workDivider, { borderTopColor: theme.backgroundElement }]} />
              <ProfileOverviewRow label="Loại hợp đồng" value={CONTRACT_LABELS[profile.contractType] || profile.contractType} badge="contract" />
              <ProfileOverviewRow label="Hình thức làm việc" value={EMPLOYMENT_LABELS[profile.employmentType] || profile.employmentType} />
              <ProfileOverviewRow label="Quỹ phép còn lại" value={`${profile.leaveRemaining}/${profile.annualLeave} ngày`} accent />
            </>}
          </View>
          <View style={[styles.accountActions, { borderTopColor: theme.backgroundElement }]}>
            <View style={styles.accountAction}>
              <ProfileOverviewAction title="Đổi mật khẩu" icon="lock-closed-outline" compact onPress={() => router.push('/profile/password')} />
            </View>
            <View style={styles.accountAction}>
              <ProfileOverviewAction title="Đăng xuất" icon="log-out-outline" danger compact onPress={confirmLogout} />
            </View>
          </View>
        </ProfileSummaryCard>
    </>}
    {!profile && !loading ? <ProfileOverviewAction title="Đăng xuất" icon="log-out-outline" danger onPress={confirmLogout} /> : null}
  </ProfilePage>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', borderBottomWidth: 1 },
  tab: { flex: 1, minHeight: 48, paddingHorizontal: Spacing.one, paddingVertical: Spacing.two, justifyContent: 'center', alignItems: 'center', borderBottomWidth: 2 },
  tabLabel: { ...TextStyles.button, textAlign: 'center' },
  editButton: { alignSelf: 'flex-end', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  editLabel: { fontSize: 13, fontWeight: '600' },
  avatarButton: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center', borderRadius: 40, borderWidth: 2 },
  avatar: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  avatarCamera: { position: 'absolute', bottom: -2, right: -2, width: 25, height: 25, borderRadius: 13,
    borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  accountActions: { flexDirection: 'row', gap: Spacing.two, borderTopWidth: 1, paddingTop: Spacing.three },
  accountAction: { flex: 1, minWidth: 0 },
  workDivider: { borderTopWidth: 1, marginVertical: Spacing.two },
});
