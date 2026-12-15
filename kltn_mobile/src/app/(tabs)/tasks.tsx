import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { taskService } from '@/services/task.service';
import { BrandColors, BottomTabInset, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { workTitle } from '@/utils/work-title';
import { CreateAdHocTaskModal } from '@/components/CreateAdHocTaskModal';
import { LiveTimer } from '@/components/LiveTimer';
import type { ApiResponse, PaginatedData, WorkManagerData, WorkNavigation, WorkSection, WorkTask, WorkTaskPage } from '@/utils/types';

const sections: { id: WorkSection; label: string }[] = [
  { id: 'mine', label: 'Việc của tôi' }, { id: 'board', label: 'Bảng công việc' },
  { id: 'review', label: 'Chờ duyệt' }, { id: 'stuck', label: 'Vướng mắc' },
  { id: 'manager', label: 'Giám sát' },
];
const statusNames: Record<WorkTask['status'], string> = {
  TODO: 'Cần làm', IN_PROGRESS: 'Đang làm', WAITING_DOCS: 'Chờ hồ sơ',
  REVIEW: 'Chờ duyệt', STUCK: 'Vướng mắc', DONE: 'Hoàn thành',
  SUBMITTED: 'Đã duyệt QC', DELIVERED: 'Đã bàn giao KH', CANCELLED: 'Đã hủy',
};
const taskTime = (value: string) => new Date(value).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false });
const taskDay = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
function dueLabel(value: string, viewedAt: Date) {
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return null;
  const day = taskDay(due) === taskDay(viewedAt) ? 'Hôm nay' : due.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' });
  return `${day}, ${taskTime(value)}`;
}
const currentPeriod = () => {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit',
  }).formatToParts(now);
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  return year && month ? `${year}-${month}` : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
function changePeriod(period: string, offset: number) {
  const [year, month] = period.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
}
function messageFrom(error: unknown) {
  if (isAxiosError<ApiResponse>(error)) return error.response?.data?.error?.message ?? 'Không thể kết nối máy chủ.';
  return error instanceof Error ? error.message : 'Không thể tải công việc.';
}

export default function TasksScreen() {
  const theme = useTheme();
  const [createOptions, setCreateOptions] = useState<Awaited<ReturnType<typeof taskService.getCreateOptions>>['data']>();
  const [showCreate, setShowCreate] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    void taskService.getCreateOptions().then(result => {
      if (active) setCreateOptions(result.data);
    }).catch(() => { if (active) setCreateOptions(undefined); });
    return () => { active = false; };
  }, []));
  const [workspace, setWorkspace] = useState<(WorkNavigation & { requestId: number }) | null>(null);
  const navigationRequest = useRef(0);
  const listRequest = useRef(0);
  const pagingRequest = useRef(false);
  const access = workspace?.access ?? null;
  const sectionCounts = workspace?.counts ?? {};
  const [section, setSection] = useState<WorkSection>('mine');
  const [viewedAt, setViewedAt] = useState(() => Date.now());
  const [period, setPeriod] = useState<string>();
  const [customerId, setCustomerId] = useState<string>();
  const [filterOpen, setFilterOpen] = useState(false);
  const [customerQuery, setCustomerQuery] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timeout = setTimeout(() => setSearch(query.trim()), 250);
    return () => clearTimeout(timeout);
  }, [query]);
  const [items, setItems] = useState<WorkTask[]>([]);
  const [pagination, setPagination] = useState<PaginatedData<WorkTask>['pagination'] | null>(null);
  const [weekSummary, setWeekSummary] = useState<WorkTaskPage['weekSummary']>(undefined);
  const [manager, setManager] = useState<WorkManagerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteTask, setNoteTask] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const loadNavigation = useCallback(async () => {
    const requestId = ++navigationRequest.current;
    listRequest.current += 1;
    setLoading(true);
    setError(null);
    // All counts start loading on entry. Opening the selected list only waits
    // for permissions, so a failed/slow count cannot block the workspace.
    const countsRequest = taskService.getWorkNavigation({ period, customerId, q: search || undefined }).catch(() => null);
    try {
      const result = await taskService.getWorkAccess();
      if (requestId !== navigationRequest.current) return;
      if (!result.success || !result.data) throw new Error(result.error?.message ?? 'Không thể tải quyền công việc');
      const permissions = result.data;
      setWorkspace(previous => ({ access: permissions, counts: {}, customers: previous?.customers, requestId }));
      setSection(previous => permissions[previous] ? previous : sections.find(item => permissions[item.id])?.id ?? 'mine');
      if (!sections.some(item => permissions[item.id])) { setItems([]); setManager(null); setLoading(false); setRefreshing(false); }
      const counts = await countsRequest;
      if (requestId !== navigationRequest.current || !counts?.success || !counts.data) return;
      const data = counts.data;
      setWorkspace(previous => previous?.requestId === requestId ? { ...previous, ...data } : previous);
    } catch (cause) {
      if (requestId === navigationRequest.current) { setError(messageFrom(cause)); setLoading(false); setRefreshing(false); }
    }
  }, [period, customerId, search]);

  useFocusEffect(useCallback(() => {
    void loadNavigation();
    return () => { navigationRequest.current += 1; listRequest.current += 1; };
  }, [loadNavigation]));

  const workspaceId = workspace?.requestId;
  const canAccessSection = workspace?.access[section];
  useEffect(() => {
    const requestId = ++listRequest.current;
    if (!canAccessSection || workspaceId !== navigationRequest.current) return;
    let active = true;
    const valid = () => active && requestId === listRequest.current && workspaceId === navigationRequest.current;
    const filters = { period, customerId, q: search || undefined };
    const request = section === 'manager'
      ? taskService.getManagerWorkspace(filters)
      : taskService.getWorkspaceTasks(section, { page: 1, limit: 20, ...filters });
    request.then(result => {
      if (!valid()) return;
      if (!result.success || !result.data) throw new Error(result.error?.message ?? 'Không thể tải công việc');
      setViewedAt(Date.now());
      setMoreBusy(false);
      pagingRequest.current = false;
      if (section === 'manager') setManager(result.data as WorkManagerData);
      else {
        const data = result.data as WorkTaskPage;
        setItems(data.items);
        setPagination(data.pagination);
        setWeekSummary(section === 'mine' ? data.weekSummary : undefined);
      }
    }).catch(cause => { if (valid()) { setError(messageFrom(cause)); setItems([]); setManager(null); setPagination(null); } })
      .finally(() => { if (valid()) { setLoading(false); setRefreshing(false); setMoreBusy(false); pagingRequest.current = false; } });
    return () => { active = false; listRequest.current += 1; };
  }, [workspaceId, period, customerId, canAccessSection, section, search]);

  const refresh = () => { setRefreshing(true); void loadNavigation(); };
  const loadMore = async () => {
    if (loading || refreshing || pagingRequest.current || !pagination || pagination.page >= pagination.totalPages || section === 'manager') return;
    const requestId = listRequest.current;
    const navigationId = navigationRequest.current;
    const valid = () => requestId === listRequest.current && navigationId === navigationRequest.current;
    pagingRequest.current = true;
    setMoreBusy(true);
    try {
      const result = await taskService.getWorkspaceTasks(section, { page: pagination.page + 1, limit: 20, period, customerId, q: search || undefined });
      if (!valid()) return;
      if (!result.success || !result.data) throw new Error(result.error?.message ?? 'Không thể tải thêm công việc');
      setItems(old => [...new Map([...old, ...result.data!.items].map(item => [item.id, item])).values()]);
      setPagination(result.data.pagination);
    } catch (cause) { if (valid()) setError(messageFrom(cause)); }
    finally { if (valid()) { setMoreBusy(false); pagingRequest.current = false; } }
  };

  const applyAction = async (taskId: string, action: 'resolve' | 'escalate', actionNote?: string) => {
    setActionBusy(true);
    try {
      const result = await taskService.workAction(taskId, action, actionNote);
      if (!result.success) throw new Error(result.error?.message ?? 'Không thể cập nhật công việc');
      setNoteTask(null);
      setNote('');
      refresh();
    } catch (cause) { Alert.alert('Không thể cập nhật', messageFrom(cause)); }
    finally { setActionBusy(false); }
  };
  const confirmEscalation = (taskId: string) => Alert.alert(
    'Chuyển lên quản lý?',
    'Thao tác sẽ được ghi vào lịch sử công việc.',
    [{ text: 'Hủy', style: 'cancel' }, { text: 'Xác nhận', onPress: () => void applyAction(taskId, 'escalate') }],
  );

  const weekPercent = weekSummary?.total ? Math.round(weekSummary.done / weekSummary.total * 100) : 0;

  const renderTask = (task: WorkTask) => {
    const steps = task.stepProgress;
    if (steps) {
      const percent = Math.round(steps.done / steps.total * 100);
      const open = () => router.push({ pathname: '/tasks/[id]', params: { id: task.id } });
      const due = task.dueAt ? dueLabel(task.dueAt, new Date(viewedAt)) : null;
      return <Pressable key={task.id} accessibilityRole="button" accessibilityLabel={`Xem kỳ ${task.title}, ${steps.done} trên ${steps.total} đầu việc hoàn thành`}
        onPress={open} style={({ pressed }) => [styles.card, styles.cardBody, styles.jobCard, {
          backgroundColor: pressed ? theme.pressedCardSurface : theme.background,
          borderColor: theme.attendanceBorder, borderTopColor: BrandColors.primary,
        }]}>
        <View style={styles.cardTop}>
          <View style={[styles.jobIcon, { backgroundColor: theme.brandSurface }]}>
            <Ionicons name="layers-outline" size={19} color={BrandColors.primary} />
          </View>
          <Text style={[styles.jobPeriod, { color: theme.textSecondary }]}>{task.period ? `Kỳ ${task.period}` : 'Công việc theo nhóm bước'}</Text>
          <Text style={[styles.statusPill, { color: task.status === 'STUCK' ? theme.error : theme.textSecondary,
            backgroundColor: task.status === 'STUCK' ? theme.dangerSurface : theme.backgroundElement }]}>{statusNames[task.status]}</Text>
        </View>
        <View style={styles.jobTitleRow}>
          <Text style={[styles.taskTitle, styles.jobTitle, { color: theme.text }]}>{workTitle(task.title, task.period)}</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
        </View>
        {task.customerName && <Text style={[styles.meta, { color: theme.textSecondary }]}>{task.customerName}</Text>}
        <View style={styles.cardTop}>
          <Text style={[styles.meta, { color: theme.textSecondary }]}>{steps.done}/{steps.total} đầu việc hoàn thành</Text>
          <Text style={[styles.taskProgressCount, { color: theme.text }]}>{percent}%</Text>
        </View>
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: steps.total, now: steps.done }}
          style={[styles.taskProgressTrack, styles.jobTrack, { backgroundColor: theme.taskProgressTrack }]}>
          <View style={[styles.taskProgressFill, { width: `${percent}%`, backgroundColor: BrandColors.primary }]} />
        </View>
        {(due || task.assigneeName) && <View style={[styles.taskFooter, styles.jobFooter, { borderTopColor: theme.attendanceBorder }]}>
          {due && <View style={styles.footerItem}><Ionicons name="time-outline" size={15} color={theme.textSecondary} />
            <Text style={[styles.footerText, { color: theme.textSecondary }]}>{due}</Text></View>}
          {task.assigneeName && <View style={styles.footerItem}><Ionicons name="person-outline" size={15} color={theme.textSecondary} />
            <Text style={[styles.footerText, { color: theme.textSecondary }]}>{task.assigneeName}</Text></View>}
        </View>}
      </Pressable>;
    }
    const waitingReview = task.status === 'REVIEW';
    const checklist = task.checklistCount;
    const checklistProgress = checklist?.total ? Math.min(100, Math.round(checklist.done / checklist.total * 100)) : 0;
    const due = task.dueAt ? dueLabel(task.dueAt, new Date(viewedAt)) : null;
    const dueIsNear = task.dueAt ? new Date(task.dueAt).getTime() < viewedAt || taskDay(new Date(task.dueAt)) === taskDay(new Date(viewedAt)) : false;
    const statusColor = task.status === 'STUCK' ? theme.error : task.status === 'TODO' || task.status === 'WAITING_DOCS' ? theme.textSecondary : BrandColors.primary;
    const statusSurface = task.status === 'STUCK' ? theme.dangerSurface : waitingReview || task.status === 'DONE' || task.status === 'SUBMITTED' ? theme.brandSurface : theme.backgroundElement;
    const category = task.categoryName && task.categoryName !== '—' ? task.categoryName : 'Công việc nội bộ';
    return <View key={task.id} style={[styles.card, { backgroundColor: theme.background, borderColor: waitingReview ? theme.taskReviewBorder : theme.border }]}>
      <Pressable onPress={() => router.push({ pathname: '/tasks/[id]', params: { id: task.id } })}
        accessibilityRole="button" accessibilityLabel={`Xem công việc ${task.title}`} style={({ pressed }) => [styles.cardBody, pressed && styles.pressedCard]}>
        <View style={styles.cardTop}>
          <Text numberOfLines={1} style={[styles.categoryPill, { color: theme.taskCategoryText, backgroundColor: theme.taskCategorySurface }]}>{category}</Text>
          <Text style={[styles.statusPill, { color: statusColor, backgroundColor: statusSurface }]}>● {task.status === 'DONE' && task.requiresReview ? 'Chờ nộp QC' : statusNames[task.status]}</Text>
        </View>
        <Text style={[styles.taskTitle, { color: theme.text }]}>{task.title}</Text>
        {task.startedAt && ['IN_PROGRESS', 'WAITING_DOCS'].includes(task.status) &&
          <LiveTimer task={task} receivedAt={viewedAt} compact />}
        {task.customerName && task.customerName !== '—' ? <Text style={[styles.meta, { color: theme.textSecondary }]} numberOfLines={1}>{task.customerName}{task.period ? ` · Kỳ ${task.period}` : ''}</Text> : null}
        {!waitingReview && checklist && checklist.total > 0 ? <View style={styles.taskProgressRow}>
          <View style={[styles.taskProgressTrack, { backgroundColor: theme.taskProgressTrack }]}>
            <View style={[styles.taskProgressFill, { width: `${checklistProgress}%`, backgroundColor: BrandColors.primary }]} />
          </View>
          <Text style={[styles.taskProgressCount, { color: theme.textSecondary }]}>{checklist.done}/{checklist.total}</Text>
        </View> : null}
        <View style={[styles.taskFooter, { borderTopColor: theme.attendanceBorder }]}>
          {waitingReview ? <>
            <View style={styles.footerItem}><Ionicons name="paper-plane-outline" size={15} color={BrandColors.primary} />
              <Text style={[styles.footerText, { color: theme.textSecondary }]}>{task.completedAt ? `${task.submittedByMe ? 'Bạn đã gửi' : 'Đã gửi'} lúc ${taskTime(task.completedAt)}` : 'Đã gửi chờ duyệt'}</Text></View>
            <Text numberOfLines={1} style={[styles.reviewerText, { color: theme.textSecondary }]}>{task.canReview ? 'Chờ bạn duyệt' : 'Đang chờ xác nhận'}</Text>
          </> : <>
            {due ? <View style={styles.footerItem}><Ionicons name="time-outline" size={15} color={dueIsNear ? theme.error : theme.textSecondary} />
              <Text style={[styles.footerText, { color: dueIsNear ? theme.error : theme.textSecondary }]}>{due}</Text></View> : <Text style={[styles.footerText, { color: theme.textSecondary }]}>Chưa đặt hạn</Text>}
            {section === 'board' && task.assigneeName ? <View style={styles.footerItem}><Ionicons name="person-outline" size={14} color={theme.textSecondary} />
              <Text numberOfLines={1} style={[styles.footerText, { color: theme.textSecondary }]}>{task.assigneeName}</Text></View> : null}
          </>}
        </View>
        {task.stuckNote ? <Text style={[styles.meta, { color: theme.error }]}>{task.stuckNote}</Text> : null}
      </Pressable>
    {(section === 'review' && task.canReview) || section === 'stuck' ? <View style={[styles.actions, { borderTopColor: theme.border }]}>
      {section === 'review' ? <>
        <Pressable style={styles.primaryButton} onPress={() => router.push({ pathname: '/tasks/[id]', params: { id: task.id, qc: '1' } })}>
          <Text style={styles.primaryText}>Xem hồ sơ QC</Text>
        </Pressable>
      </> : <>
        {task.canResolve ? <Pressable disabled={actionBusy} style={styles.primaryButton} onPress={() => { setNoteTask(task.id); setNote(''); }}><Text style={styles.primaryText}>Gỡ vướng</Text></Pressable> : null}
        {task.canEscalate ? <Pressable disabled={actionBusy} style={styles.textButton} onPress={() => confirmEscalation(task.id)}><Text style={{ color: theme.warning }}>Chuyển cấp trên</Text></Pressable> : null}
      </>}
    </View> : null}
    {noteTask === task.id && task.canResolve ? <View style={styles.noteForm}>
      <TextInput multiline maxLength={2000} value={note} onChangeText={setNote}
        accessibilityLabel="Hướng xử lý vướng mắc"
        placeholder="Nhập hướng xử lý cụ thể" placeholderTextColor={theme.textSecondary}
        style={[styles.noteInput, { color: theme.text, borderColor: theme.border }]} />
      <View style={styles.actions}>
        <Pressable style={styles.textButton} onPress={() => setNoteTask(null)}><Text style={{ color: theme.text }}>Hủy</Text></Pressable>
        <Pressable disabled={actionBusy || !note.trim()} style={[styles.primaryButton, (actionBusy || !note.trim()) && styles.disabled]}
          onPress={() => void applyAction(task.id, 'resolve', note.trim())}><Text style={styles.primaryText}>Gửi</Text></Pressable>
      </View>
    </View> : null}
    </View>;
  };

  const renderManager = () => manager ? <View style={styles.list}>
    <Text style={[styles.groupTitle, { color: theme.text }]}>{manager.totalParents} hợp đồng / dự án · {manager.period === 'ALL' ? 'Tất cả kỳ' : `Kỳ ${manager.period}`}</Text>
    <Text style={[styles.groupTitle, { color: theme.text }]}>Tiến độ theo dịch vụ</Text>
    {manager.categoryStats.map(item => <View key={item.categoryId} style={[styles.card, styles.cardBody, { backgroundColor: theme.background, borderColor: theme.border }]}>
      <View style={styles.cardTop}><Text style={[styles.taskTitle, { color: theme.text }]}>{item.categoryName}</Text><Text style={[styles.percent, { color: BrandColors.primary }]}>{item.progressPercent}%</Text></View>
      <Text style={[styles.meta, { color: theme.textSecondary }]}>{item.doneSubs}/{item.totalSubs} hoàn thành · {item.doingSubs} đang làm · {item.stuckSubs} vướng mắc</Text>
    </View>)}
    <Text style={[styles.groupTitle, { color: theme.text }]}>Khối lượng theo nhân viên</Text>
    {manager.userStats.filter(item => item.totalTasks > 0).map(item => <View key={item.userId} style={[styles.card, styles.cardBody, { backgroundColor: theme.background, borderColor: theme.border }]}>
      <Text style={[styles.taskTitle, { color: theme.text }]}>{item.userName}</Text>
      <Text style={[styles.meta, { color: theme.textSecondary }]}>{item.doneTasks}/{item.totalTasks} hoàn thành · {item.reviewTasks} chờ duyệt · {item.stuckTasks} vướng mắc</Text>
    </View>)}
  </View> : null;

  return <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: theme.attendanceSurface }]}>
    <View style={[styles.header, { backgroundColor: theme.background, borderBottomColor: theme.attendanceBorder }]}>
      <Ionicons name="clipboard-outline" size={19} color={BrandColors.primary} />
      <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>Công việc</Text>
      {createOptions?.canCreate && <Pressable accessibilityRole="button" accessibilityLabel="Tạo việc tự do"
        onPress={() => setShowCreate(true)} style={[styles.createButton, { backgroundColor: theme.brandSurface }]}>
        <Ionicons name="add" size={18} color={theme.text} />
        <Text style={[styles.sectionLabel, { color: theme.text }]}>Tạo việc</Text>
      </Pressable>}
    </View>
    {!access && loading ? <View style={styles.center}><ActivityIndicator color={BrandColors.primary} /></View> : !access ?
      <View style={styles.center}><Text style={{ color: theme.error }}>{error ?? 'Không thể tải quyền công việc'}</Text><Pressable onPress={() => void loadNavigation()}><Text style={{ color: BrandColors.primary }}>Thử lại</Text></Pressable></View> : <>
      <View style={styles.sections}>
        {sections.filter(item => access[item.id]).map(item => <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: section === item.id }}
          onPress={() => { if (section === item.id) return; listRequest.current += 1; setLoading(true); setError(null); setSection(item.id); setQuery(''); setNoteTask(null); setNote(''); }}
          style={[styles.sectionButton, { backgroundColor: section === item.id ? BrandColors.primary : theme.background, borderColor: section === item.id ? BrandColors.primary : theme.border }]}>
          <Text style={[styles.sectionLabel, { color: section === item.id ? BrandColors.onPrimary : theme.text }]}>{item.label} ({sectionCounts[item.id] ?? '—'})</Text>
        </Pressable>)}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={BrandColors.primary} />} contentContainerStyle={styles.content}>
        {section === 'mine' && !loading && weekSummary ? <View style={[styles.weekCard, { backgroundColor: theme.background, borderColor: theme.taskReviewBorder }]}>
            <View style={styles.weekHeading}><View style={styles.weekTitleRow}><Ionicons name="trending-up-outline" size={20} color={BrandColors.primary} />
              <Text style={[styles.weekTitle, { color: theme.text }]}>Đầu việc trong tuần</Text></View>
              <Text style={[styles.weekPercent, { color: BrandColors.primary }]}>{weekPercent}%</Text></View>
            <View style={[styles.weekTrack, { backgroundColor: theme.taskProgressTrack }]}>
              <View style={[styles.weekFill, { width: `${weekPercent}%`, backgroundColor: BrandColors.primary }]} />
              <Text style={[styles.weekCount, { color: weekPercent > 50 ? BrandColors.onPrimary : theme.text }]}>{weekSummary.done}/{weekSummary.total}</Text>
            </View>
            <View style={styles.weekStats}>
              <View style={[styles.weekStat, { backgroundColor: theme.pressedCardSurface }]}><Ionicons name="alarm-outline" size={20} color={theme.error} />
                <View><Text style={[styles.statLabel, { color: theme.textSecondary }]}>Hạn hôm nay</Text><Text style={[styles.statValue, { color: theme.text }]}>{weekSummary.dueToday} <Text style={styles.statUnit}>việc</Text></Text></View></View>
              <View style={[styles.weekStat, { backgroundColor: theme.pressedCardSurface }]}><Ionicons name="hourglass-outline" size={20} color={BrandColors.primary} />
                <View><Text style={[styles.statLabel, { color: theme.textSecondary }]}>Chờ duyệt</Text><Text style={[styles.statValue, { color: theme.text }]}>{weekSummary.review} <Text style={styles.statUnit}>việc</Text></Text></View></View>
            </View>
          </View> : null}
        <View style={[styles.searchShell, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
          <Ionicons name="search-outline" size={18} color={theme.textSecondary} />
          <TextInput value={query} onChangeText={setQuery} accessibilityLabel="Tìm công việc" placeholder="Tìm tên việc hoặc khách hàng" placeholderTextColor={theme.textSecondary}
            style={[styles.searchField, { color: theme.text }]} />
          {query !== '' && <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" onPress={() => setQuery('')} style={styles.clearSearch}>
            <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
          </Pressable>}
        </View>
        <View style={styles.periodRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Kỳ trước" style={styles.textButton} onPress={() => setPeriod(value => changePeriod(value && value !== 'ALL' ? value : currentPeriod(), -1))}><Ionicons name="chevron-back" size={21} color={theme.text} /></Pressable>
          <Pressable accessibilityRole="button" onPress={() => setPeriod(value => value === 'ALL' ? undefined : 'ALL')} style={styles.textButton}>
            <Text style={{ color: theme.text, fontWeight: '600' }}>{period && period !== 'ALL' ? `Kỳ ${period}` : period === 'ALL' || section !== 'manager' ? 'Tất cả kỳ' : `Kỳ ${currentPeriod()}`}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Kỳ sau" style={styles.textButton} onPress={() => setPeriod(value => changePeriod(value && value !== 'ALL' ? value : currentPeriod(), 1))}><Ionicons name="chevron-forward" size={21} color={theme.text} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Lọc khách hàng" onPress={() => setFilterOpen(true)} style={[styles.textButton, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}>
            <Ionicons name="options-outline" size={18} color={theme.text} /><Text numberOfLines={1} style={{ color: theme.text, maxWidth: 125 }}>
              {customerId === 'INTERNAL' ? 'Việc nội bộ' : workspace?.customers?.find(customer => customer.id === customerId)?.name ?? 'Khách hàng'}
            </Text>
          </Pressable>
        </View>
        {error ? <View style={[styles.feedback, { backgroundColor: theme.dangerSurface }]}><Text style={{ color: theme.error }}>{error}</Text><Pressable onPress={refresh}><Text style={{ color: theme.error, fontWeight: '700' }}>Thử lại</Text></Pressable></View> : null}
        {!sections.some(item => access[item.id]) ? <View style={styles.center}><Text style={{ color: theme.textSecondary }}>Bạn chưa được cấp quyền xem Công việc.</Text></View> : loading ? <View style={styles.center}><ActivityIndicator color={BrandColors.primary} /></View> : section === 'manager' ? renderManager() :
          items.length ? <View style={styles.list}>{items.map(renderTask)}{pagination && pagination.page < pagination.totalPages ?
            <Pressable disabled={moreBusy} onPress={() => void loadMore()} style={styles.more}><Text style={{ color: BrandColors.primary, fontWeight: '700' }}>{moreBusy ? 'Đang tải…' : 'Xem thêm'}</Text></Pressable> : null}</View> :
          <View style={styles.center}><Ionicons name="file-tray-outline" size={36} color={theme.textSecondary} /><Text style={{ color: theme.textSecondary }}>Chưa có công việc trong mục này.</Text></View>}
      </ScrollView>
    </>}
    <Modal visible={filterOpen} animationType="slide" onRequestClose={() => setFilterOpen(false)}>
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <Pressable accessibilityRole="button" onPress={() => setFilterOpen(false)}>
            <Text style={[styles.heading, { color: theme.text }]}>‹ Lọc khách hàng</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <TextInput value={customerQuery} onChangeText={setCustomerQuery} placeholder="Tìm khách hàng" placeholderTextColor={theme.textSecondary}
            style={[styles.search, { color: theme.text, borderColor: theme.border }]} />
          {[{ id: '', name: 'Tất cả khách hàng' }, { id: 'INTERNAL', name: 'Việc nội bộ' }, ...(workspace?.customers ?? [])
            .filter(customer => customer.name.toLocaleLowerCase('vi').includes(customerQuery.trim().toLocaleLowerCase('vi')))].map(customer =>
            <Pressable key={customer.id} accessibilityRole="button" accessibilityState={{ selected: (customerId ?? '') === customer.id }}
              onPress={() => { setCustomerId(customer.id || undefined); setFilterOpen(false); }}
              style={[styles.cardBody, { backgroundColor: (customerId ?? '') === customer.id ? theme.brandSurface : theme.background }]}>
              <Text style={{ color: theme.text }}>{customer.name}</Text>
            </Pressable>)}
        </ScrollView>
      </SafeAreaView>
    </Modal>
    {showCreate && createOptions && <CreateAdHocTaskModal options={createOptions} onClose={() => setShowCreate(false)}
      onCreated={() => { setShowCreate(false); refresh(); Alert.alert('Đã tạo công việc'); }} />}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  createButton: { marginLeft: 'auto', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, borderRadius: 10 },
  searchShell: { minHeight: 46, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 13, paddingLeft: 12, gap: 8, marginBottom: 8 },
  searchField: { flex: 1, minWidth: 0, minHeight: 46, paddingVertical: 8 },
  clearSearch: { width: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  jobCard: { borderTopWidth: 3 },
  jobIcon: { width: 35, height: 35, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  jobPeriod: { flex: 1, fontSize: 12, fontWeight: '700' },
  jobTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  jobTitle: { flex: 1 },
  jobTrack: { flex: 0, width: '100%', height: 6 },
  jobFooter: { flexWrap: 'wrap', gap: 8 },
  safe: { flex: 1 }, header: { minHeight: 52, paddingHorizontal: Spacing.three, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }, heading: { fontSize: 17, lineHeight: 24, fontWeight: '700' },
  sections: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: Spacing.three, paddingTop: Spacing.two, gap: 6 },
  sectionButton: { minHeight: 44, justifyContent: 'center', borderRadius: 12, borderWidth: 1, paddingHorizontal: 9 },
  sectionLabel: { fontSize: 12, fontWeight: '700' },
  content: { padding: Spacing.three, paddingBottom: BottomTabInset + Spacing.four, flexGrow: 1 },
  weekCard: { borderWidth: 1, borderRadius: 15, padding: 12, marginBottom: 10, gap: 8 },
  weekHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  weekTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  weekTitle: { fontSize: 14, fontWeight: '700' },
  weekPercent: { fontSize: 14, fontWeight: '800' },
  weekTrack: { height: 20, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  weekFill: { position: 'absolute', left: 0, top: 0, bottom: 0, height: '100%', borderRadius: 10 },
  weekCount: { zIndex: 1, fontSize: 11, fontWeight: '700' },
  weekStats: { flexDirection: 'row', gap: Spacing.two },
  weekStat: { flex: 1, minWidth: 0, borderRadius: 9, padding: 9, flexDirection: 'row', alignItems: 'center', gap: 9 },
  statLabel: { fontSize: 10 }, statValue: { fontSize: 17, fontWeight: '800' }, statUnit: { fontSize: 11, fontWeight: '600' },
  search: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: Spacing.three, marginBottom: Spacing.three },
  list: { gap: Spacing.two }, card: { borderWidth: 1, borderRadius: 13, overflow: 'hidden' }, cardBody: { padding: 13, gap: 7 },
  pressedCard: { opacity: 0.78 }, cardTop: { flexDirection: 'row', gap: Spacing.two, justifyContent: 'space-between', alignItems: 'center' },
  categoryPill: { maxWidth: '62%', overflow: 'hidden', borderRadius: 5, paddingHorizontal: 7, paddingVertical: 3, fontSize: 10, fontWeight: '600' },
  statusPill: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4, fontSize: 10, fontWeight: '700' },
  taskTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
  taskProgressRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 2 },
  taskProgressTrack: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  taskProgressFill: { height: '100%', borderRadius: 3 },
  taskProgressCount: { minWidth: 30, textAlign: 'right', fontSize: 11, fontWeight: '700' },
  taskFooter: { borderTopWidth: 1, marginTop: 3, paddingTop: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  footerItem: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  footerText: { fontSize: 11, lineHeight: 16, flexShrink: 1 }, reviewerText: { fontSize: 10, fontStyle: 'italic', flexShrink: 1, textAlign: 'right' },
  meta: { fontSize: 11, lineHeight: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two, padding: Spacing.two, borderTopWidth: 1 },
  primaryButton: { minHeight: 38, borderRadius: 8, backgroundColor: BrandColors.primary, paddingHorizontal: Spacing.three, justifyContent: 'center' },
  primaryText: { color: BrandColors.onPrimary, fontWeight: '700', fontSize: 12 }, textButton: { minHeight: 38, paddingHorizontal: Spacing.two, justifyContent: 'center' },
  noteForm: { padding: Spacing.two }, noteInput: { minHeight: 80, borderWidth: 1, borderRadius: 8, padding: Spacing.two, textAlignVertical: 'top' },
  disabled: { opacity: 0.5 }, center: { minHeight: 180, justifyContent: 'center', alignItems: 'center', gap: Spacing.two },
  feedback: { padding: Spacing.two, borderRadius: 8, marginBottom: Spacing.two, gap: Spacing.one },
  more: { minHeight: 44, justifyContent: 'center', alignItems: 'center' }, groupTitle: { fontSize: 15, fontWeight: '700', marginTop: Spacing.two },
  percent: { fontSize: 16, fontWeight: '700' }, periodRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: Spacing.four, marginBottom: Spacing.three },
});
