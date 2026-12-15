import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ProfilePage } from '@/components/profile-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lookupService } from '@/services/lookup.service';
import { CONTRACT_BILLING_LABELS, CONTRACT_STATUS_LABELS, contractKind, lookupDate } from '@/utils/lookup';
import { profileErrorMessage } from '@/utils/profile';
import { LeadContactButtons, LeadButton, LeadIcon, leadMoney } from '@/components/lead-ui';
import type { LookupAccess, LookupContract, LookupCustomer, LookupCustomerStatus, PaginatedData } from '@/utils/types';
import { CustomerStatusBadge } from '@/components/customer-status-badge';
import { ContractStatusBadge } from '@/components/contract-summary-ui';

const filters: { value?: LookupCustomerStatus; label: string }[] = [
  { label: 'Tất cả' }, { value: 'ACTIVE', label: 'Đang hoạt động' }, { value: 'ONBOARDING', label: 'Đang tiếp nhận' },
  { value: 'PAUSED', label: 'Tạm ngưng' }, { value: 'ENDED', label: 'Đã dừng' },
];

type Tab = 'customers' | 'contracts';
type Item = LookupCustomer | LookupContract;

export default function LookupScreen() {
  const { tab: requestedTab } = useLocalSearchParams<{ tab?: Tab }>();
  return <LookupContent key={requestedTab || 'default'} requestedTab={requestedTab} />;
}

function LookupContent({ requestedTab }: { requestedTab?: Tab }) {
  const theme = useTheme();
  const [access, setAccess] = useState<LookupAccess | null>(null);
  const [accessError, setAccessError] = useState('');
  const [tab, setTab] = useState<Tab>(requestedTab === 'contracts' ? 'contracts' : 'customers');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<LookupCustomerStatus>();
  const [contractStatus, setContractStatus] = useState<string>();
  const [contractType, setContractType] = useState<string>();
  const contractFilters = useMemo(() => ({
    status: contractStatus,
    contractType: contractType === 'PHU_LUC' ? undefined : contractType,
    docType: contractType ? contractType === 'PHU_LUC' ? 'PHU_LUC' : 'HOP_DONG' : undefined,
  }), [contractStatus, contractType]);
  const [revision, setRevision] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const listKey = useRef('');
  const accessRevision = useRef(0);

  useEffect(() => { const timer = setTimeout(() => setSearch(query.trim()), 300); return () => clearTimeout(timer); }, [query]);
  useFocusEffect(useCallback(() => {
    let active = true;
    accessRevision.current += 1;
    listKey.current = `access:${accessRevision.current}:${revision}`;
    void lookupService.access().then(data => {
      if (!active) return;
      setAccess(data);
      setItems([]);
      setTotalPages(0);
      setAccessError('');
      setTab(current => data[current] ? current : data.customers ? 'customers' : 'contracts');
    }).catch(cause => { if (active) setAccessError(profileErrorMessage(cause, 'Không thể kiểm tra quyền tra cứu.')); });
    return () => { active = false; };
  }, [revision]));

  useEffect(() => {
    const key = `${accessRevision.current}:${tab}:${search}:${status ?? ''}:${contractStatus ?? ''}:${contractType ?? ''}:${revision}`;
    listKey.current = key;
    if (!access || !access[tab]) return;
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setLoading(true);
      setLoadingMore(false);
      setItems([]);
      setPage(1);
      setError('');
      try {
        const data = tab === 'customers' ? await lookupService.customers(search, 1, status) : await lookupService.contracts(search, 1, contractFilters);
        if (active) { setItems(data.items); setTotalPages(data.pagination.totalPages); }
      } catch (cause) { if (active) setError(profileErrorMessage(cause, 'Không thể tải danh sách.')); }
      finally { if (active) setLoading(false); }
    });
    return () => { active = false; };
  }, [access, tab, search, status, contractStatus, contractType, contractFilters, revision]);

  const loadMore = async () => {
    if (loading || loadingMore || page >= totalPages) return;
    const key = listKey.current;
    setLoadingMore(true);
    setError('');
    try {
      const data: PaginatedData<Item> = tab === 'customers'
        ? await lookupService.customers(search, page + 1, status) : await lookupService.contracts(search, page + 1, contractFilters);
      if (listKey.current !== key) return;
      setItems(previous => [...previous, ...data.items]);
      setPage(data.pagination.page);
    } catch (cause) { if (listKey.current === key) {
      if (isAxiosError(cause) && [401, 403, 404].includes(cause.response?.status ?? 0)) { setItems([]); setTotalPages(0); setRevision(value => value + 1); }
      setError(profileErrorMessage(cause, 'Không thể tải thêm.'));
    } }
    finally { if (listKey.current === key) setLoadingMore(false); }
  };

  return <ProfilePage title="Khách hàng & Hợp đồng" icon="business-outline" back compactHeader
    refreshing={loading && items.length > 0} onRefresh={() => setRevision(value => value + 1)}>
    <View style={[styles.search, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
      <Ionicons name="search-outline" size={19} color={theme.textSecondary} />
      <TextInput value={query} onChangeText={setQuery} maxLength={100} autoCorrect={false}
        accessibilityLabel="Tìm khách hàng hoặc hợp đồng" placeholder={tab === 'customers' ? 'Tên, mã hồ sơ, MST hoặc điện thoại' : 'Tên khách hàng hoặc số hợp đồng'}
        placeholderTextColor={theme.textSecondary} style={[styles.searchInput, { color: theme.text }]} />
    </View>
    {access ? <View style={[styles.tabs, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
      {(['customers', 'contracts'] as const).filter(key => access[key]).map(key =>
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
          onPress={() => setTab(key)} style={[styles.tab, tab === key && { backgroundColor: theme.brandSurface }]}>
          <Text style={[styles.tabText, { color: tab === key ? BrandColors.primary : theme.textSecondary }]}>
            {key === 'customers' ? 'Khách hàng' : 'Hợp đồng'}
          </Text>
        </Pressable>)}
    </View> : null}
    {tab === 'customers' && access?.customers && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {filters.map(filter => <LeadButton chip key={filter.label} label={filter.label} selected={status === filter.value} onPress={() => setStatus(filter.value)} />)}
    </ScrollView>}
    {tab === 'contracts' && access?.contracts && <View style={{ gap: 6 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <LeadButton chip label="Mọi trạng thái" selected={!contractStatus} onPress={() => setContractStatus(undefined)} />
        {Object.entries(CONTRACT_STATUS_LABELS).map(([value, label]) =>
          <LeadButton chip key={value} label={label} selected={contractStatus === value} onPress={() => setContractStatus(value)} />)}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <LeadButton chip label="Mọi loại" selected={!contractType} onPress={() => setContractType(undefined)} />
        {([['DINH_KY', 'Định kỳ'], ['VU_VIEC', 'Vụ việc'], ['PHU_LUC', 'Phụ lục']] as const).map(([value, label]) =>
          <LeadButton chip key={value} label={label} selected={contractType === value} onPress={() => setContractType(value)} />)}
      </ScrollView>
    </View>}
    {accessError ? <Text style={[styles.feedback, { color: theme.error }]}>{accessError}</Text> : null}
    {accessError && !access ? <Pressable onPress={() => setRevision(value => value + 1)} style={styles.retry}>
      <Text style={styles.retryText}>Thử lại</Text></Pressable> : null}
    {access && !access.customers && !access.contracts ?
      <Text style={[styles.feedback, { color: theme.textSecondary }]}>Bạn chưa có quyền tra cứu khách hàng hoặc hợp đồng.</Text> : null}
    {loading || (!access && !accessError) ? <ActivityIndicator color={BrandColors.primary} /> : null}
    {error ? <Text style={[styles.feedback, { color: theme.error }]}>{error}</Text> : null}
    {error && !items.length ? <Pressable onPress={() => setRevision(value => value + 1)} style={styles.retry}>
      <Text style={styles.retryText}>Thử lại</Text></Pressable> : null}
    {!loading && access?.[tab] && !error && items.length === 0 ?
      <Text style={[styles.feedback, { color: theme.textSecondary }]}>Không tìm thấy {tab === 'customers' ? 'khách hàng' : 'hợp đồng'} phù hợp.</Text> : null}
    {access?.[tab] ? items.map(item => 'customer' in item ?
      <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Xem hợp đồng ${item.contractCode || item.customer.name}`}
        onPress={() => router.push({ pathname: '/lookup/contracts/[id]', params: { id: item.id } })}
        style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.pressedCardSurface : theme.background, borderColor: theme.attendanceBorder }]}>
        <View style={styles.cardHeading}><LeadIcon icon="document-text-outline" />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>{item.contractCode || 'Hợp đồng chưa có số'}</Text>
            <Text style={[styles.meta, { color: theme.textSecondary }]}>{item.customer.name}</Text>
          </View>
          <Ionicons name="chevron-forward" size={17} color={theme.textSecondary} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <ContractStatusBadge contract={item} />
          <Text style={[styles.meta, { color: theme.textSecondary }]}>{contractKind(item.docType, item.contractType)}</Text>
        </View>
        {(item.documentEnd || (item.recurringNetFee ?? item.value) != null) && <View style={[styles.contractMeta, { borderTopColor: theme.attendanceBorder }]}>
          {item.documentEnd && <View style={styles.contractDate}>
            <Ionicons name="calendar-outline" size={15} color={theme.textSecondary} />
            <Text style={[styles.meta, { color: theme.textSecondary }]}>Đến {lookupDate(item.documentEnd)}</Text>
          </View>}
          {(item.recurringNetFee ?? item.value) != null && <Text style={{ color: theme.text, fontWeight: '700', flexShrink: 1 }}>
            {leadMoney((item.recurringNetFee ?? item.value)!)}{item.recurringNetFee != null && item.billingCycle ? ` / ${CONTRACT_BILLING_LABELS[item.billingCycle] ?? item.billingCycle}` : ''}
          </Text>}
        </View>}
      </Pressable> :
      <View key={item.id} style={[styles.card, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Xem khách hàng ${item.name}`}
          onPress={() => router.push({ pathname: '/lookup/customers/[id]', params: { id: item.id } })} style={{ gap: 8 }}>
          <View style={styles.cardHeading}><LeadIcon icon="business-outline" />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>{item.name}</Text>
              <Text style={[styles.meta, { color: theme.textSecondary }]}>{[item.fileCode, item.taxCode && `MST ${item.taxCode}`].filter(Boolean).join(' · ') || 'Chưa có mã hồ sơ'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={17} color={theme.textSecondary} /></View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <CustomerStatusBadge status={item.serviceStatus} />
            {item.assignee && <Text style={[styles.meta, { color: theme.textSecondary }]}>Phụ trách · {item.assignee.name}</Text>}
          </View>
        </Pressable>
        {item.primaryContact && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 5, borderTopWidth: 1, borderTopColor: theme.attendanceBorder }}>
          <View style={{ flex: 1 }}>
            {item.primaryContact.name && <Text style={{ color: theme.text, fontWeight: '600' }}>{item.primaryContact.name}</Text>}
            {item.primaryContact.phone && <Text style={[styles.meta, { color: theme.textSecondary }]}>{item.primaryContact.phone}</Text>}
          </View>
          {item.primaryContact.phone && <LeadContactButtons compact phone={item.primaryContact.phone} />}
        </View>}
      </View>) : null}
    {access?.[tab] && page < totalPages && items.length ? <Pressable accessibilityRole="button" onPress={() => { void loadMore(); }}
      disabled={loadingMore} style={[styles.more, { borderColor: theme.border, backgroundColor: theme.background }]}>
      {loadingMore ? <ActivityIndicator color={BrandColors.primary} /> : <Text style={styles.moreText}>Xem thêm</Text>}
    </Pressable> : null}
  </ProfilePage>;
}

const styles = StyleSheet.create({
  contractMeta: { borderTopWidth: 1, paddingTop: 9, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  contractDate: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  search: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three,
    flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  searchInput: { flex: 1, minWidth: 0, height: 46, fontSize: 14, outlineWidth: 0 },
  tabs: { flexDirection: 'row', borderWidth: 1, borderRadius: 14, padding: 4, gap: 4 },
  tab: { flex: 1, minHeight: 44, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  tabText: { fontSize: 14, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 15, padding: Spacing.three, gap: Spacing.two },
  cardHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  cardTitle: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  feedback: { textAlign: 'center', padding: Spacing.four, fontSize: 14 },
  retry: { alignSelf: 'center', padding: Spacing.two }, retryText: { color: BrandColors.primary, fontWeight: '700' },
  more: { minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  moreText: { color: BrandColors.primary, fontWeight: '700' },
});
