import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { leadService } from '@/services/lead.service';
import { useTheme } from '@/hooks/use-theme';
import { LeadButton, LeadCard, LeadContactButtons, LeadIcon, LeadInput, LeadScreen, LeadStatusBadge, leadContent, leadError, leadMoney, leadStatuses } from '@/components/lead-ui';
import { BrandColors } from '@/constants/theme';
import type { LeadList } from '@/utils/types';

export default function LeadsScreen() {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string>();
  const [search, setSearch] = useState('');
  const [data, setData] = useState<LeadList>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const request = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (page = 1) => {
    if (page > 1 && inFlight.current) return;
    const current = ++request.current;
    inFlight.current = true;
    setBusy(true);
    setError('');
    if (page === 1) setData(undefined);
    try {
      const result = await leadService.list(search, status, page);
      if (current === request.current) setData(previous => ({ ...result, items: page > 1 ? [...(previous?.items ?? []), ...result.items] : result.items }));
    } catch (cause) {
      if (current === request.current) setError(leadError(cause));
    } finally {
      if (current === request.current) { setBusy(false); inFlight.current = false; }
    }
  }, [search, status]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { request.current += 1; inFlight.current = false; };
  }, [load]));
  return <LeadScreen title="Cơ hội bán hàng" action={data?.canCreate && <LeadButton label="Tạo mới" icon="add" primary onPress={() => router.push('/leads/create' as Href)} />}>
    <FlatList keyboardShouldPersistTaps="handled" contentContainerStyle={leadContent}
      data={data?.items ?? []} keyExtractor={item => item.id} onRefresh={() => void load()} refreshing={busy && !!data && data.page === 1}
      ListHeaderComponent={<View style={{ gap: 12 }}>
        <LeadInput search label="Tìm cơ hội" placeholder="Công ty, MST, liên hệ, điện thoại" value={query} onChangeText={setQuery} maxLength={120} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <LeadButton chip label="Tất cả" selected={!status} onPress={() => setStatus(undefined)} />
          {Object.entries(leadStatuses).map(([value, label]) => <LeadButton chip key={value} label={label} selected={status === value} onPress={() => setStatus(value)} />)}
        </ScrollView>
      </View>}
      ListEmptyComponent={busy ? <ActivityIndicator color={BrandColors.primary} /> : !error ? <LeadCard title="Chưa có cơ hội phù hợp" icon="search-outline"><Text style={{ color: theme.textSecondary }}>Thử đổi từ khóa hoặc bộ lọc trạng thái.</Text></LeadCard> : undefined}
      ListFooterComponent={error ? <View style={{ gap: 6 }}><Text accessibilityRole="alert" style={{ color: theme.error }}>{error}</Text><LeadButton label="Thử lại" onPress={() => void load()} /></View>
        : data && data.page < data.totalPages ? <LeadButton label={busy ? 'Đang tải…' : 'Xem thêm'} disabled={busy} onPress={() => void load(data.page + 1)} /> : undefined}
      renderItem={({ item }) => <LeadCard>
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/leads/[id]', params: { id: item.id } } as Href)}
          style={({ pressed }) => ({ gap: 10, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <LeadIcon icon="briefcase-outline" />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ color: theme.text, fontWeight: '700', fontSize: 16 }}>{item.companyName || item.title}</Text>
              <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{[item.taxCode && `MST ${item.taxCode}`, item.source].filter(Boolean).join(' · ') || 'Chưa có mã số thuế'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
            <LeadStatusBadge status={item.status} />
            <Text style={{ color: BrandColors.primary, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{leadMoney(item.value)}</Text>
          </View>
        </Pressable>
        {(item.contactName || item.contactPhone) && <View style={{ borderTopWidth: 1, borderTopColor: theme.attendanceBorder, paddingTop: 5, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            {item.contactName && <Text style={{ color: theme.text, fontWeight: '600' }}>{item.contactName}</Text>}
            {item.contactPhone && <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{item.contactPhone}</Text>}
          </View>
          {item.contactPhone && <LeadContactButtons compact phone={item.contactPhone} />}
        </View>}
      </LeadCard>}
    />
  </LeadScreen>;
}
