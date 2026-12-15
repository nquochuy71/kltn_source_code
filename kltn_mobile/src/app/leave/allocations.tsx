import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';
import { ProfilePage, ProfileFeedback } from '@/components/profile-ui';
import { LeaveButton, LeaveCard } from '@/components/leave-ui';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { leaveService } from '@/services/leave.service';
import { leaveData } from '@/utils/leave';
import { profileErrorMessage } from '@/utils/profile';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { LeaveAllocationPage } from '@/utils/types';

const labels = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REFUSED: 'Từ chối' };
const dateLabel = (date: string) => date.split('-').reverse().join('/');
export default function MyAllocationsScreen() {
  const theme = useTheme();
  const [data, setData] = useState<LeaveAllocationPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);
  const reload = useCallback(async () => {
    const version = getAuthSessionVersion();
    const id = ++request.current; setLoading(true); setError('');
    const valid = () => id === request.current && version === getAuthSessionVersion();
    try { const result = leaveData(await leaveService.getAllocations()); if (valid()) setData(result); }
    catch (cause) { if (valid()) setError(profileErrorMessage(cause, 'Không thể tải cấp phép.')); }
    finally { if (valid()) setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void reload(); return () => { request.current += 1; }; }, [reload]));
  const more = async () => {
    if (busy || loading || !data || data.pagination.page >= data.pagination.totalPages) return;
    const id = request.current, version = getAuthSessionVersion(); setBusy(true);
    const valid = () => id === request.current && version === getAuthSessionVersion();
    try {
      const next = leaveData(await leaveService.getAllocations(data.pagination.page + 1));
      if (valid()) setData(previous => ({ ...next, items: [...new Map([...(previous?.items ?? []), ...next.items].map(item => [item.id, item])).values()] }));
    } catch (cause) { if (valid()) setError(profileErrorMessage(cause, 'Không thể tải thêm.')); }
    finally { setBusy(false); }
  };
  return <ProfilePage title="Cấp phép của tôi" back compactHeader refreshing={loading && Boolean(data)} onRefresh={() => void reload()}>
    {loading ? <ActivityIndicator color={BrandColors.primary} /> : null}
    <ProfileFeedback message={error} error />
    {error ? <LeaveButton title="Thử lại" secondary onPress={() => void reload()} /> : null}
    {!loading && !error && !data?.items.length ? <Text style={{ color: theme.textSecondary }}>Chưa có khoản cấp phép.</Text> : null}
    {data?.items.map(item => <LeaveCard key={item.id} title={item.leaveTypeLabel}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><Text style={{ color: theme.text, flex: 1, fontWeight: '700' }}>{item.name}</Text><Text style={{ color: item.status === 'APPROVED' ? BrandColors.primary : theme.textSecondary }}>{labels[item.status]}</Text></View>
      <Text style={{ color: theme.text }}>{item.days.toLocaleString('vi-VN')} ngày</Text>
      <Text style={{ color: theme.textSecondary }}>{dateLabel(item.startDate)} – {item.endDate ? dateLabel(item.endDate) : 'Không giới hạn'}</Text>
      {item.note ? <Text style={{ color: theme.textSecondary }}>{item.note}</Text> : null}
      {item.refusalReason ? <Text style={{ color: theme.error }}>{item.refusalReason}</Text> : null}
    </LeaveCard>)}
    {data && data.pagination.page < data.pagination.totalPages ? <LeaveButton title="Xem thêm" secondary busy={busy} onPress={() => void more()} /> : null}
  </ProfilePage>;
}
