import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ProfileFeedback, ProfileLoadState, ProfilePage } from '@/components/profile-ui';
import { ProfileOverviewCard, ProfileOverviewRow, ProfileSummaryCard } from '@/components/profile-overview-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { employeeService } from '@/services/employee.service';
import { chatService } from '@/services/chat.service';
import { chatData, chatError } from '@/utils/chat';
import { CONTRACT_LABELS, displayProfileDate, EMPLOYMENT_LABELS, profileErrorMessage } from '@/utils/profile';
import type { EmployeePublicProfile } from '@/utils/types';

export default function EmployeePublicProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const employeeId = typeof id === 'string' ? id : '';
  return <EmployeePublicProfileContent key={employeeId} employeeId={employeeId} />;
}

function EmployeePublicProfileContent({ employeeId }: { employeeId: string }) {
  const theme = useTheme();
  const [profile, setProfile] = useState<EmployeePublicProfile | null>(null);
  const [avatar, setAvatar] = useState<{ version: string; dataUrl: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openingChat, setOpeningChat] = useState(false);
  const [chatFeedback, setChatFeedback] = useState('');

  const openChat = async () => {
    if (openingChat) return;
    setOpeningChat(true);
    setChatFeedback('');
    try {
      const conversation = chatData(await chatService.openDirect(employeeId));
      router.push({ pathname: '/chat/[id]', params: { id: conversation.id } });
    } catch (cause) { setChatFeedback(chatError(cause)); }
    finally { setOpeningChat(false); }
  };

  const load = useCallback(async () => {
    if (!employeeId) { setError('Mã nhân viên không hợp lệ.'); setLoading(false); return; }
    setLoading(true);
    try {
      const data = await employeeService.getProfile(employeeId);
      setProfile(data);
      setError('');
    } catch (cause) {
      setProfile(null);
      setError(profileErrorMessage(cause, 'Không thể tải hồ sơ nhân viên.'));
    } finally { setLoading(false); }
  }, [employeeId]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  useEffect(() => {
    let active = true;
    if (profile?.id === employeeId && profile.avatarUrl) {
      const version = profile.avatarUrl;
      void employeeService.getAvatar(employeeId).then(data => { if (active) setAvatar({ version, dataUrl: data }); }).catch(() => {});
    }
    return () => { active = false; };
  }, [employeeId, profile?.id, profile?.avatarUrl]);

  return <ProfilePage title="Hồ sơ nhân viên" back compactHeader refreshing={loading && Boolean(profile)} onRefresh={() => { void load(); }}>
    {!profile ? <ProfileLoadState loading={loading} error={error} retry={() => { void load(); }} /> : <>
      <ProfileFeedback message={error} error />
      <ProfileSummaryCard name={profile.name} position={profile.positionName} department={profile.departmentName}
        contract={CONTRACT_LABELS[profile.contractType] || profile.contractType} code={profile.code}
        hireDate={displayProfileDate(profile.hireDate)}
        avatar={<View style={[styles.avatar, { backgroundColor: theme.brandSurface }]}>
          {avatar?.version === profile.avatarUrl ? <Image source={{ uri: avatar.dataUrl }} style={styles.avatarImage} accessibilityLabel={`Ảnh đại diện ${profile.name}`} /> :
            <Ionicons name="person-outline" size={38} color={BrandColors.primary} accessible={false} />}
        </View>}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Nhắn tin cho ${profile.name}`}
          accessibilityState={{ busy: openingChat, disabled: openingChat }} disabled={openingChat}
          onPress={() => { void openChat(); }}
          style={({ pressed }) => [styles.chatButton, { backgroundColor: theme.brandSurface, opacity: pressed ? 0.75 : 1 }]}>
          {openingChat ? <ActivityIndicator color={BrandColors.primary} /> : <Ionicons name="chatbubble-ellipses-outline" size={18} color={BrandColors.primary} accessible={false} />}
          <Text style={styles.chatButtonLabel}>Nhắn tin</Text>
        </Pressable>
        <ProfileFeedback message={chatFeedback} error />
      </ProfileSummaryCard>
      <ProfileOverviewCard title="Thông tin liên hệ" icon="mail-outline">
        <ProfileOverviewRow label="Email" value={profile.email} icon="mail-outline" />
        <ProfileOverviewRow label="Số điện thoại" value={profile.phone} icon="call-outline" />
      </ProfileOverviewCard>
      <ProfileOverviewCard title="Thông tin công việc" icon="id-card-outline">
        <ProfileOverviewRow label="Phòng ban" value={profile.departmentName} />
        <ProfileOverviewRow label="Vị trí" value={profile.positionName} />
        <ProfileOverviewRow label="Quản lý trực tiếp" value={profile.supervisorName} />
        <ProfileOverviewRow label="Loại hợp đồng" value={CONTRACT_LABELS[profile.contractType] || profile.contractType} badge="contract" />
        <ProfileOverviewRow label="Hình thức làm việc" value={EMPLOYMENT_LABELS[profile.employmentType] || profile.employmentType} />
      </ProfileOverviewCard>
      {loading ? <ActivityIndicator color={BrandColors.primary} /> : null}
    </>}
  </ProfilePage>;
}

const styles = StyleSheet.create({
  avatar: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: 80, height: 80, borderRadius: 40 },
  chatButton: { minHeight: 44, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
  chatButtonLabel: { color: BrandColors.primary, fontSize: 15, lineHeight: 21, fontWeight: '700' },
});
