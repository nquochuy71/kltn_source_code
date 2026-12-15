import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { isAxiosError } from 'axios';
import { ProfileFeedback, ProfileField } from '@/components/profile-ui';
import { LeaveSelect } from '@/components/leave-select';
import { LeaveAttachment } from '@/components/leave-attachment';
import { LeaveBalance, LeaveButton, LeaveCard, LeaveEmptyState, LeavePage, leavePeriodLabel } from '@/components/leave-ui';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLeaveRequests } from '@/hooks/use-leave-requests';
import { leaveService } from '@/services/leave.service';
import { LEAVE_FILTERS, leaveData, leaveError, leaveToday } from '@/utils/leave';
import { displayProfileDate } from '@/utils/profile';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { LeaveChangeAction, LeaveDraftList, LeaveFilter, LeaveRequestItem, MyLeaveList } from '@/utils/types';

const decisionLabels = { APPROVED: 'Phê duyệt đơn nghỉ phép', REJECTED: 'Từ chối đơn nghỉ phép', WITHDRAW: 'Rút đơn', REQUEST_CANCEL: 'Yêu cầu hủy đơn', APPROVE_CANCEL: 'Chấp thuận hủy', REJECT_CANCEL: 'Từ chối hủy' };
type DecisionAction = 'APPROVED' | 'REJECTED' | LeaveChangeAction;
const needsReason = (action: DecisionAction) => ['REJECTED', 'WITHDRAW', 'REQUEST_CANCEL', 'REJECT_CANCEL'].includes(action);
type DraftSummary = { search: string; count: number; refreshKey: number };

export function LeaveRequestsScreen({ approvals = false }: { approvals?: boolean }) {
  const theme = useTheme();
  const [mode, setMode] = useState(approvals), [context, setContext] = useState<MyLeaveList | null>(null), [error, setError] = useState('');
  const reloadContext = useRef<() => void>(() => {});
  useFocusEffect(useCallback(() => {
    let active = true; const version = getAuthSessionVersion();
    const refresh = () => { void leaveService.getMine('ALL', 1, 1).then(leaveData).then(data => {
      if (active && version === getAuthSessionVersion()) { setContext(data); setError(''); }
    }).catch(cause => { if (active && version === getAuthSessionVersion()) { setContext(null); setError(leaveError(cause)); } }); };
    reloadContext.current = refresh; refresh();
    return () => { active = false; };
  }, []));
  if (!context) return <LeavePage title="Đơn từ">{error ? <><ProfileFeedback message={error} error /><LeaveButton title="Thử lại" onPress={() => reloadContext.current()} /></> : <ActivityIndicator color={BrandColors.primary} />}</LeavePage>;
  return <LeaveRequestsContent key={mode ? 'approvals' : 'mine'} approvals={mode} context={context} setMode={setMode} onChanged={() => reloadContext.current()} theme={theme} />;
}

function LeaveRequestsContent({ approvals, context, setMode, onChanged, theme }: {
  approvals: boolean; context: MyLeaveList; setMode: (value: boolean) => void; onChanged: () => void; theme: ReturnType<typeof useTheme>;
}) {
  const [search, setSearch] = useState(''), [query, setQuery] = useState(''), [departmentId, setDepartmentId] = useState<string | undefined>();
  const [filterOpen, setFilterOpen] = useState(false), [drafts, setDrafts] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0), [draftSummary, setDraftSummary] = useState<DraftSummary | null>(null);
  useEffect(() => { const timer = setTimeout(() => setQuery(search.trim()), 300); return () => clearTimeout(timer); }, [search]);
  const [year, setYear] = useState(() => Number(leaveToday().slice(0, 4)));
  const list = useLeaveRequests(approvals, query, departmentId, year);
  const personal = list.data && 'balance' in list.data ? list.data : context;
  const counts = list.data?.counts ?? (approvals ? context.approvalCounts : context.counts);
  const includeDrafts = !approvals && !drafts && list.filter === 'ALL';
  const statusTabs: { value: LeaveFilter | 'DRAFT'; label: string }[] = approvals ? LEAVE_FILTERS.filter(item => item.value !== 'ALL') : [LEAVE_FILTERS[0], { value: 'DRAFT', label: 'Nháp' }, ...LEAVE_FILTERS.slice(1)];
  const [decision, setDecision] = useState<{ request: LeaveRequestItem; status: DecisionAction } | null>(null);
  const [rejectReason, setRejectReason] = useState(''), [decisionError, setDecisionError] = useState('');
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [uncertain, setUncertain] = useState(false);
  const mutation = useRef(false), focused = useRef(false);
  useFocusEffect(useCallback(() => { focused.current = true; return () => { focused.current = false; }; }, []));
  const openDecision = (request: LeaveRequestItem, status: DecisionAction) => {
    setDecisionError(''); setRejectReason(''); setNotice(''); setUncertain(false); setDecision({ request, status });
  };
  const closeDecision = () => { if (!mutation.current) { setDecision(null); setDecisionError(''); } };
  const confirm = async () => {
    if (!decision || mutation.current || uncertain) return;
    if (needsReason(decision.status) && rejectReason.trim().length < 3) { setDecisionError('Nhập lý do từ chối có ít nhất 3 ký tự.'); return; }
    mutation.current = true; setBusy(true); setDecisionError(''); const version = getAuthSessionVersion();
    try {
      const result = decision.status === 'APPROVED' || decision.status === 'REJECTED'
        ? await leaveService.decide(decision.request.id, decision.status, decision.status === 'REJECTED' ? rejectReason.trim() : undefined)
        : await leaveService.change(decision.request.id, decision.status, needsReason(decision.status) ? rejectReason.trim() : undefined); leaveData(result);
      if (!focused.current || version !== getAuthSessionVersion()) return;
      setDecision(null); setNotice(result.message || 'Đã xử lý đơn nghỉ phép.'); await list.reload(); onChanged();
    } catch (cause) {
      if (!focused.current || version !== getAuthSessionVersion()) return;
      if (isAxiosError(cause) && (!cause.response || cause.response.status >= 500)) { setUncertain(true); setDecisionError('Chưa xác nhận được kết quả. Hãy đóng cửa sổ và tải lại danh sách trước khi xử lý tiếp.'); }
      else { setDecisionError(leaveError(cause)); if (isAxiosError(cause) && [403, 409].includes(cause.response?.status || 0)) { setUncertain(true); await list.reload(); } }
    } finally { mutation.current = false; if (focused.current) setBusy(false); }
  };
  const modeTabs = <View style={[styles.modeTabs, { borderColor: theme.border }]}>
    {[{ value: false, label: 'Đơn của tôi' }, ...(context.canApprove ? [{ value: true, label: `Cần tôi duyệt${context.approvalPending ? ` (${context.approvalPending})` : ''}` }] : [])].map(tab => <Pressable key={String(tab.value)} accessibilityRole="tab"
      accessibilityLabel={tab.value ? 'Cần tôi duyệt' : 'Đơn của tôi'} accessibilityState={{ selected: tab.value === approvals, disabled: busy }} disabled={busy} onPress={() => setMode(tab.value)}
      style={[styles.modeTab, { borderBottomColor: tab.value === approvals ? BrandColors.primary : theme.background }]}>
      <Text style={[styles.modeLabel, { color: tab.value === approvals ? BrandColors.primary : theme.textSecondary }]}>{tab.label}</Text>
    </Pressable>)}
  </View>;
  return <LeavePage title={approvals ? 'Duyệt đơn nghỉ phép' : 'Đơn từ'} refreshing={list.loading && Boolean(list.data)} onRefresh={() => { if (!mutation.current) { void list.reload(); onChanged(); setRefreshKey(value => value + 1); } }}
    actions={<Pressable accessibilityRole="button" accessibilityLabel="Tạo mới" style={styles.createAction} disabled={busy} onPress={() => router.push('/leave/create' as Href)}><Ionicons name="add" size={19} color={BrandColors.primary} /><Text style={[styles.createLabel, { color: BrandColors.primary }]}>Tạo mới</Text></Pressable>}>
    {modeTabs}
    {!approvals ? <><LeaveSelect label="Phép năm" value={String(year)} options={[...new Set([year - 1, year, year + 1, ...personal.balances.map(item => item.year)])].sort().map(value => ({ value: String(value), label: `Năm ${value}` }))} disabled={busy} onChange={value => setYear(Number(value))} /><LeaveBalance data={personal} />
      <LeaveButton title="Cấp phép của tôi" secondary icon="calendar-outline" onPress={() => router.push('/leave/allocations' as Href)} />
      {(personal.typeBalances ?? []).filter(item => item.code !== 'ANNUAL').map(item => <Text key={item.code} style={[styles.detail, { color: theme.textSecondary }]}>{item.label}: khả dụng {item.available} ngày · đang giữ {item.pending} ngày</Text>)}
      <Text style={[styles.detail, { color: theme.textSecondary }]}>Số dư tính từ khoản cấp đã duyệt còn hiệu lực và đơn nghỉ. Chưa có khoản cấp thì số dư bằng 0.</Text></> : <View style={[styles.summary, { backgroundColor: theme.background, borderColor: theme.border }]}>
      <View style={styles.summaryCell}><Ionicons name="time-outline" size={21} color={BrandColors.primary} /><View><Text style={[styles.detail, { color: theme.textSecondary }]}>Đang chờ xử lý</Text><Text accessibilityLabel="Số đơn đang chờ xử lý" style={[styles.summaryValue, { color: BrandColors.primary }]}>{context.approvalCounts.pending + context.approvalCounts.cancel_requested} đơn</Text></View></View>
      <View style={[styles.summaryCell, { borderLeftWidth: 1, borderColor: theme.border }]}><Ionicons name="checkmark-circle-outline" size={21} color={theme.primary} /><View><Text style={[styles.detail, { color: theme.textSecondary }]}>Đã được duyệt</Text><Text accessibilityLabel="Số đơn đã được duyệt" style={[styles.summaryValue, { color: theme.text }]}>{context.approvalCounts.approved} đơn</Text></View></View>
    </View>}
      <View style={styles.searchRow}><View style={[styles.search, { borderColor: theme.border, backgroundColor: theme.background }]}>
        <Ionicons name="search-outline" size={17} color={theme.textSecondary} /><TextInput value={search} onChangeText={setSearch} accessibilityLabel={approvals ? 'Tìm theo tên hoặc mã nhân viên' : 'Tìm đơn theo lý do'}
          placeholder={approvals ? 'Tìm theo tên hoặc mã nhân viên…' : 'Tìm đơn theo lý do…'} placeholderTextColor={theme.textSecondary} style={[styles.searchInput, { color: theme.text }]} />
        {search ? <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" onPress={() => setSearch('')} style={styles.clearSearch}><Ionicons name="close" size={17} color={theme.textSecondary} /></Pressable> : null}
      </View>{approvals ? <Pressable accessibilityRole="button" accessibilityLabel="Lọc phòng ban" accessibilityState={{ expanded: filterOpen }} onPress={() => setFilterOpen(value => !value)} style={[styles.headerAction, styles.filterButton, { backgroundColor: theme.background, borderColor: departmentId ? BrandColors.primary : theme.border }]}><Ionicons name="options-outline" size={21} color={BrandColors.primary} /></Pressable> : null}</View>
      {approvals && filterOpen ? <LeaveCard title="Phòng ban"><View style={styles.departmentOptions}>{[{ id: '', name: 'Tất cả' }, ...context.departments].map(item => <Pressable key={item.id} accessibilityRole="radio" accessibilityLabel={`Phòng ban: ${item.name}`} accessibilityState={{ selected: (departmentId || '') === item.id }} onPress={() => setDepartmentId(item.id || undefined)}
        style={[styles.departmentOption, { backgroundColor: departmentId === item.id || !departmentId && !item.id ? theme.brandSurface : theme.backgroundElement }]}><Text style={[styles.detail, { color: theme.text }]}>{item.name}</Text></Pressable>)}</View></LeaveCard> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.statusTabs, { borderColor: theme.border }]} contentContainerStyle={styles.statusContent}>{statusTabs.map(filter => {
        const selected = filter.value === (drafts && !approvals ? 'DRAFT' : list.filter);
        const count = filter.value === 'DRAFT' ? personal.draftCount : filter.value === 'ALL' ? counts.total + personal.draftCount : counts[filter.value.toLowerCase() as Exclude<keyof MyLeaveList['counts'], 'total'>];
        return <Pressable accessibilityRole="tab" accessibilityLabel={filter.label} key={filter.value} accessibilityState={{ selected, disabled: busy }} disabled={busy}
          onPress={() => { setNotice(''); setDrafts(filter.value === 'DRAFT'); if (filter.value !== 'DRAFT') list.setFilter(filter.value); }} style={[styles.statusTab, { borderBottomColor: selected ? BrandColors.primary : theme.attendanceSurface }]}>
          <Text style={[styles.statusLabel, { color: selected ? BrandColors.primary : theme.textSecondary }]}>{filter.label}{count ? ` ${count}` : ''}</Text></Pressable>;
      })}</ScrollView>
    {drafts && !approvals ? <DraftList key={refreshKey} search={query} refreshKey={refreshKey} types={context.leaveTypes} onChanged={() => { onChanged(); void list.reload(); }} /> : <>
      {includeDrafts ? <DraftList key={refreshKey} embedded search={query} refreshKey={refreshKey} onCount={setDraftSummary} types={context.leaveTypes} onChanged={() => { onChanged(); void list.reload(); }} /> : null}
      {approvals ? <View style={styles.sectionHeading}><Text style={[styles.detail, { color: theme.textSecondary }]}>{query || departmentId ? 'KẾT QUẢ LỌC' : 'DANH SÁCH ĐƠN'}</Text><Text numberOfLines={1} style={[styles.scope, { color: BrandColors.primary }]}>{departmentId ? context.departments.find(item => item.id === departmentId)?.name : 'Phòng ban: Tất cả'}</Text></View> : null}
      <ProfileFeedback message={notice} />
      {list.error ? <><ProfileFeedback message={list.error} error /><LeaveButton title="Tải lại danh sách" secondary onPress={() => { void list.reload(); }} /></> : null}
      {list.loading ? <ActivityIndicator color={BrandColors.primary} accessibilityLabel="Đang tải đơn nghỉ phép" /> : !list.error && list.data?.requests.length === 0 && (!includeDrafts || draftSummary?.search === query && draftSummary.refreshKey === refreshKey && draftSummary.count === 0) ? <LeaveEmptyState /> : null}
      {list.data?.requests.map(item => <LeaveCard key={item.id}>
        <View style={styles.cardHeader}>
          {approvals ? <View style={[styles.avatar, { backgroundColor: theme.brandSurface }]}><Text style={[styles.initials, { color: BrandColors.primary }]}>{item.userName.trim().split(/\s+/).slice(-2).map(part => part[0]).join('')}</Text></View> : null}
          <View style={styles.flex}><View style={styles.personRow}>{approvals ? <Pressable accessibilityRole="button"
            accessibilityLabel={`Xem hồ sơ ${item.userName}`} onPress={() => router.push({ pathname: '/employees/[id]', params: { id: item.userId } })}>
            <Text style={[styles.person, { color: BrandColors.primary }]}>{item.userName}</Text>
          </Pressable> : <Text style={[styles.person, { color: theme.text }]}>{item.leaveTypeLabel}</Text>}
            {approvals ? <Text style={[styles.employeeCode, { color: theme.primary, backgroundColor: theme.backgroundElement }]}>{item.userCode}</Text> : null}</View>
            {approvals ? <Text style={[styles.detail, { color: theme.textSecondary }]}>{item.positionName || item.departmentName}</Text> : null}
            {approvals && item.positionName ? <Text style={[styles.detail, { color: theme.textSecondary }]}>{item.departmentName}</Text> : null}</View>
          <View style={[styles.pill, { backgroundColor: item.status === 'REJECTED' ? theme.backgroundElement : theme.brandSurface }]}><Text style={[styles.pillText, { color: item.status === 'REJECTED' ? theme.error : BrandColors.primary }]}>{approvals ? `• ${item.leaveTypeLabel}` : LEAVE_FILTERS.find(filter => filter.value === item.status)?.label}</Text></View>
        </View>
        <View style={[styles.cardBody, { backgroundColor: theme.attendanceSurface }]}>
          <View style={styles.infoRow}><Ionicons name="calendar-outline" size={16} color={BrandColors.primary} /><View style={styles.flex}>
            <Text style={[styles.detail, { color: theme.textSecondary }]}>Thời gian nghỉ · {leavePeriodLabel(item.period)}</Text>
            <Text style={[styles.date, { color: theme.text }]}>{displayProfileDate(item.startDate)}{item.startDate !== item.endDate ? ` – ${displayProfileDate(item.endDate)}` : ''} <Text style={{ color: BrandColors.primary }}>({item.totalDays.toLocaleString('vi-VN')} ngày)</Text></Text>
          </View></View>
          <View style={styles.infoRow}><Ionicons name="reorder-two-outline" size={16} color={theme.textSecondary} /><View style={styles.flex}><Text style={[styles.detail, { color: theme.textSecondary }]}>Lý do</Text><Text selectable style={[styles.reason, { color: theme.text }]}>{item.reason}</Text></View></View>
          {item.attachments.map(file => <LeaveAttachment key={file.id} file={file} />)}
          {item.rejectReason ? <Text selectable style={[styles.reason, { color: theme.error }]}>Lý do từ chối: {item.rejectReason}</Text> : null}
          {item.assignedApproverName && (item.status === 'PENDING' || item.status === 'CANCEL_REQUESTED') ? <Text style={[styles.detail, { color: BrandColors.primary }]}>Đang chờ {item.assignedApproverName}{item.escalatedApproverName ? ` hoặc ${item.escalatedApproverName}` : ''} duyệt</Text> : null}
          {item.approvalMode === 'BOTH' && item.firstApprovedAt ? <Text style={[styles.detail, { color: BrandColors.primary }]}>Cấp trên đã duyệt; đang chờ người phụ trách ngày nghỉ.</Text> : null}
          {item.cancellationReason ? <Text style={[styles.detail, { color: theme.textSecondary }]}>Lý do rút/hủy: {item.cancellationReason}</Text> : null}
          {item.cancellationRejectReason ? <Text style={[styles.detail, { color: theme.error }]}>Từ chối hủy: {item.cancellationRejectReason}</Text> : null}
          {item.status === 'CANCEL_REQUESTED' ? <Text style={[styles.detail, { color: theme.warning }]}>Công và phép vẫn giữ đến khi được chấp thuận hủy.</Text> : null}
          {item.approverName ? <Text style={[styles.detail, { color: theme.textSecondary }]}>Người xử lý: {item.approverName}</Text> : null}
          <View style={styles.sectionHeading}><Text style={[styles.timestamp, { color: theme.textSecondary }]}>{new Date(item.createdAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</Text><Text style={[styles.scope, { color: BrandColors.primary }]}>{approvals ? item.yearCharges.map(charge => `Quỹ ${charge.year}: ${charge.days} ngày`).join(' · ') || 'Không trừ phép năm' : LEAVE_FILTERS.find(filter => filter.value === item.status)?.label}</Text></View>
        </View>
        {!approvals && (item.status === 'PENDING' || item.status === 'APPROVED') ? <LeaveButton title={item.status === 'PENDING' ? 'Rút đơn' : 'Yêu cầu hủy'} secondary disabled={busy || list.loading} onPress={() => openDecision(item, item.status === 'PENDING' ? 'WITHDRAW' : 'REQUEST_CANCEL')} /> : null}
        {approvals && item.status === 'CANCEL_REQUESTED' ? <View style={styles.actions}><View style={styles.flex}><LeaveButton title="Từ chối hủy" danger disabled={busy || list.loading} onPress={() => openDecision(item, 'REJECT_CANCEL')} /></View><View style={styles.flex}><LeaveButton title="Chấp thuận hủy" disabled={busy || list.loading} onPress={() => openDecision(item, 'APPROVE_CANCEL')} /></View></View> : null}
        {approvals && item.status === 'PENDING' ? <View style={styles.actions}><View style={styles.flex}><LeaveButton title="Từ chối" icon="close" danger disabled={busy || list.loading} onPress={() => openDecision(item, 'REJECTED')} /></View><View style={styles.flex}><LeaveButton title={item.approvalMode === 'BOTH' && !item.firstApprovedAt ? 'Duyệt bước 1' : 'Phê duyệt'} icon="checkmark" disabled={busy || list.loading} onPress={() => openDecision(item, 'APPROVED')} /></View></View> : null}
      </LeaveCard>)}
      {list.data?.pagination.hasMore ? <LeaveButton title="Xem thêm" secondary busy={list.moreLoading} disabled={list.loading || busy} onPress={list.loadMore} /> : null}
    </>}
    <Modal visible={Boolean(decision)} transparent animationType="fade" onRequestClose={closeDecision}>
      <KeyboardAvoidingView style={[styles.backdrop, { backgroundColor: theme.modalBackdrop }]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Đóng xác nhận" disabled={busy} onPress={closeDecision} />
        <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: theme.background, borderColor: theme.border }]}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialogContent}>
          <Text accessibilityRole="header" style={[styles.dialogTitle, { color: theme.text }]}>{decision ? decisionLabels[decision.status] : ''}</Text>
          <Text style={[styles.reason, { color: theme.text }]}>{decision?.request.userName}</Text>
          <Text style={[styles.detail, { color: theme.textSecondary }]}>{displayProfileDate(decision?.request.startDate || '')} – {displayProfileDate(decision?.request.endDate || '')} · {decision?.request.totalDays} ngày · {decision ? leavePeriodLabel(decision.request.period) : ''}</Text>
          {decision && needsReason(decision.status) ? <ProfileField label="Lý do" value={rejectReason} onChangeText={setRejectReason} multiline maxLength={1000} editable={!busy && !uncertain} placeholder="Nhập lý do (tối thiểu 3 ký tự)" /> : null}
          <ProfileFeedback message={decisionError} error />
          {uncertain ? <LeaveButton title="Đóng và tải lại" secondary onPress={() => { closeDecision(); void list.reload(); }} /> : <View style={styles.actions}>
            <View style={styles.flex}><LeaveButton title="Hủy" secondary disabled={busy} onPress={closeDecision} /></View><View style={styles.flex}><LeaveButton title="Xác nhận" busy={busy} danger={decision?.status === 'REJECTED' || decision?.status === 'REJECT_CANCEL' || decision?.status === 'WITHDRAW'} onPress={() => { void confirm(); }} /></View></View>}
        </ScrollView></View>
      </KeyboardAvoidingView>
    </Modal>
  </LeavePage>;
}

function DraftList({ onChanged, types, search, embedded = false, refreshKey, onCount }: {
  onChanged: () => void; types: MyLeaveList['leaveTypes']; search: string; embedded?: boolean; refreshKey: number; onCount?: (value: DraftSummary) => void;
}) {
  const theme = useTheme();
  const [data, setData] = useState<LeaveDraftList | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [confirmDelete, setConfirmDelete] = useState('');
  const active = useRef(false), ticket = useRef(0), mutation = useRef(false);
  const load = useCallback(async (page = 1) => {
    const version = getAuthSessionVersion(), id = ++ticket.current; setBusy(true);
    try { const value = leaveData(await leaveService.getDrafts(page, search)); if (active.current && version === getAuthSessionVersion() && ticket.current === id) { setData(old => page === 1 || !old ? value : { ...value, drafts: [...old.drafts, ...value.drafts.filter(item => !old.drafts.some(previous => previous.id === item.id))] }); setError(''); onCount?.({ search, count: value.pagination.totalItems, refreshKey }); } }
    catch (cause) { if (active.current && version === getAuthSessionVersion() && ticket.current === id) setError(leaveError(cause)); }
    finally { if (active.current && ticket.current === id) setBusy(false); }
  }, [search, refreshKey, onCount]);
  useFocusEffect(useCallback(() => { active.current = true; void load(); return () => { active.current = false; ticket.current++; }; }, [load]));
  const remove = async (id: string) => {
    if (mutation.current) return;
    mutation.current = true; setBusy(true); const version = getAuthSessionVersion();
    try { leaveData(await leaveService.deleteDraft(id)); if (active.current && version === getAuthSessionVersion()) { setConfirmDelete(''); await load(); onChanged(); } }
    catch (cause) { if (active.current && version === getAuthSessionVersion()) setError(leaveError(cause)); }
    finally { mutation.current = false; if (active.current) setBusy(false); }
  };
  return <>
    <ProfileFeedback message={error} error />
    {error ? <LeaveButton title="Tải lại bản nháp" secondary busy={busy} onPress={() => { void load(); }} /> : null}
    {busy ? <ActivityIndicator color={BrandColors.primary} accessibilityLabel="Đang tải bản nháp" /> : !error && !embedded && data?.drafts.length === 0 ? <LeaveEmptyState message={search ? 'Không tìm thấy bản nháp phù hợp.' : 'Chưa có bản nháp.'} /> : null}
    {data?.drafts.map(item => <LeaveCard key={item.id}>
      <View style={styles.sectionHeading}><Text style={[styles.person, { color: theme.text }]}>{types.find(type => type.code === item.leaveTypeCode)?.label || item.leaveTypeCode || 'Đơn chưa chọn loại'}</Text><Text style={[styles.detail, { color: theme.warning }]}>Bản nháp</Text></View>
      <Text style={[styles.detail, { color: theme.textSecondary }]}>{item.startDate ? displayProfileDate(item.startDate) : 'Chưa chọn ngày'} · {leavePeriodLabel(item.period)} · {item.attachments.length} tệp</Text>
      <Text numberOfLines={3} style={[styles.reason, { color: theme.text }]}>{item.reason || 'Chưa nhập lý do'}</Text>
      <View style={styles.actions}><View style={styles.flex}><LeaveButton title="Tiếp tục soạn" disabled={busy} onPress={() => router.push({ pathname: '/leave/create', params: { draftId: item.id } } as unknown as Href)} /></View>
        <LeaveButton title={confirmDelete === item.id ? 'Xác nhận xóa' : 'Xóa nháp'} danger disabled={busy} onPress={() => { if (confirmDelete === item.id) void remove(item.id); else setConfirmDelete(item.id); }} /></View>
      {confirmDelete === item.id ? <LeaveButton title="Hủy xóa" secondary onPress={() => setConfirmDelete('')} /> : null}
    </LeaveCard>)}
    {data?.pagination.hasMore ? <LeaveButton title="Xem thêm bản nháp" secondary busy={busy} onPress={() => { void load(data.pagination.page + 1); }} /> : null}
  </>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 }, headerAction: { minWidth: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  createAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8 }, createLabel: { fontSize: 12, fontWeight: '600' },
  modeTabs: { flexDirection: 'row', borderBottomWidth: 1 }, modeTab: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderBottomWidth: 2 }, modeLabel: { fontSize: 14, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8 }, searchRow: { flexDirection: 'row', gap: 8 }, search: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 10, borderWidth: 1, borderRadius: 7 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 12, paddingVertical: 10, paddingRight: 4 }, clearSearch: { width: 36, height: 42, alignItems: 'center', justifyContent: 'center' }, filterButton: { borderWidth: 1, borderRadius: 7 },
  departmentOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, departmentOption: { padding: 10, borderRadius: 7, minHeight: 44, justifyContent: 'center' },
  statusContent: { flexGrow: 1 }, statusTabs: { flexGrow: 0, flexShrink: 0, borderBottomWidth: 1 }, statusTab: { minWidth: 72, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, paddingHorizontal: 2 }, statusLabel: { fontSize: 11, fontWeight: '600' },
  summary: { flexDirection: 'row', paddingVertical: 12, borderWidth: 1, borderRadius: 10 }, summaryCell: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, summaryValue: { fontSize: 16, fontWeight: '700', marginTop: 2 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, scope: { fontSize: 10, lineHeight: 16, flexShrink: 1, textAlign: 'right' }, detail: { fontSize: 11, lineHeight: 16 }, timestamp: { fontSize: 10, lineHeight: 16 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, avatar: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' }, initials: { fontSize: 13, fontWeight: '700' },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }, person: { fontSize: 14, lineHeight: 19, fontWeight: '700', flexShrink: 1 }, employeeCode: { fontSize: 9, paddingHorizontal: 4, paddingVertical: 3, borderRadius: 4, maxWidth: 85 },
  pill: { maxWidth: '40%', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 12 }, pillText: { fontSize: 10, lineHeight: 15, fontWeight: '600' },
  cardBody: { padding: 10, borderRadius: 7, gap: 12 }, infoRow: { flexDirection: 'row', gap: 8 }, date: { fontSize: 12, lineHeight: 18, fontWeight: '600' }, reason: { fontSize: 13, lineHeight: 19 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 }, dialog: { maxHeight: '90%', width: '100%', maxWidth: 440, borderWidth: 1, borderRadius: 16 }, dialogContent: { padding: 16, gap: 16 }, dialogTitle: { fontSize: 18, fontWeight: '700' },
});
