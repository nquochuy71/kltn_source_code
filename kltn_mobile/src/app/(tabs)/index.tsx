import { useCallback, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NotificationButton } from '@/components/notification-button';
import { NotificationPermission } from '@/components/notification-permission';
import { calendarCategory } from '@/components/CalendarMonthGrid';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { attendanceService } from '@/services/attendance.service';
import { calendarService } from '@/services/calendar.service';
import { aiService } from '@/services/ai.service';
import { leaveService } from '@/services/leave.service';
import { lookupService } from '@/services/lookup.service';
import { leadService } from '@/services/lead.service';
import { profileService } from '@/services/profile.service';
import { taskService } from '@/services/task.service';
import { useAuthStore } from '@/stores/auth.store';
import { attendanceDate, attendanceTime, attendanceTodayLabel } from '@/utils/attendance';
import { calendarToday, itemsOnDate } from '@/utils/calendar';
import { leaveData } from '@/utils/leave';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { AttendanceToday, CalItem, LookupAccess, MyLeaveList, WorkAccess } from '@/utils/types';

type Shortcut = { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; href: Href; badge?: number | null };
const PERMISSION_CACHE_MS = 60_000;
const accessDenied = (result: PromiseSettledResult<unknown>) => result.status === 'rejected' &&
  isAxiosError(result.reason) && [401, 403, 404].includes(result.reason.response?.status ?? 0);

export default function DashboardScreen() {
  const theme = useTheme();
  const user = useAuthStore(state => state.user);
  const requestId = useRef(0);
  const loaded = useRef(false);
  // Screen-local cache is discarded together with the authenticated screen.
  const permissionFetchedAt = useRef({ lookup: 0, work: 0, ai: 0, leads: 0 });
  const [canViewLeads, setCanViewLeads] = useState(false);
  const [canUseAi, setCanUseAi] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [partialFailure, setPartialFailure] = useState(false);
  const [attendance, setAttendance] = useState<AttendanceToday | null>(null);
  const [leave, setLeave] = useState<MyLeaveList | null>(null);
  const [access, setAccess] = useState<LookupAccess | null>(null);
  const [workAccess, setWorkAccess] = useState<WorkAccess | null>(null);
  const [taskCount, setTaskCount] = useState<number | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [todayAgenda, setTodayAgenda] = useState<CalItem[] | null>();

  const loadData = useCallback(async (pull = false) => {
    const id = ++requestId.current;
    const version = getAuthSessionVersion();
    if (pull) setRefreshing(true);
    else if (!loaded.current) setLoading(true);
    const now = Date.now();
    const date = calendarToday();
    void calendarService.getFeed({ from: date, to: date, scope: 'MINE' }).then(feed => {
      if (id === requestId.current && version === getAuthSessionVersion()) setTodayAgenda(itemsOnDate(feed.items, date).slice(0, 2));
    }).catch(() => {
      if (id === requestId.current && version === getAuthSessionVersion()) setTodayAgenda(null);
    });
    const refreshLookup = pull || now - permissionFetchedAt.current.lookup >= PERMISSION_CACHE_MS;
    const refreshWork = pull || now - permissionFetchedAt.current.work >= PERMISSION_CACHE_MS;
    const refreshAi = pull || now - permissionFetchedAt.current.ai >= PERMISSION_CACHE_MS;
    if (pull || now - permissionFetchedAt.current.leads >= PERMISSION_CACHE_MS) {
      void leadService.canView().then(allowed => {
        if (id === requestId.current && version === getAuthSessionVersion()) {
          setCanViewLeads(allowed);
          permissionFetchedAt.current.leads = Date.now();
        }
      }).catch(() => {
        if (id === requestId.current && version === getAuthSessionVersion()) setCanViewLeads(false);
      });
    }
    // Avatar is fetched from its authenticated endpoint on every focus/refresh.
    // It does not depend on login metadata or wait for unrelated dashboard APIs.
    void profileService.getAvatar().then(dataUrl => {
      if (id === requestId.current && version === getAuthSessionVersion()) setAvatar(dataUrl);
    }).catch(cause => {
      if (id !== requestId.current || version !== getAuthSessionVersion()) return;
      // Missing/deleted photos fall back to initials. A temporary network error
      // must not discard a photo that has already loaded for this session.
      if (isAxiosError(cause) && cause.response?.status === 404) setAvatar(null);
    });
    const [attendanceResult, leaveResult, accessResult, workAccessResult, tasksResult, aiResult] = await Promise.allSettled([
      attendanceService.getToday(), leaveService.getMine('ALL', 1, 1),
      refreshLookup ? lookupService.access() : Promise.resolve(null),
      refreshWork ? taskService.getWorkAccess() : Promise.resolve(null),
      taskService.getWorkspaceTasks('mine', { limit: 1 }),
      refreshAi ? aiService.providers() : Promise.resolve(null),
    ]);
    if (id !== requestId.current || version !== getAuthSessionVersion()) return;
    let failed = false;
    // Keep the visible snapshot during a background refresh or transient outage.
    // Authoritative access errors still remove data the user can no longer read.
    if (attendanceResult.status === 'fulfilled' && attendanceResult.value.success && attendanceResult.value.data) setAttendance(attendanceResult.value.data);
    else { failed = true; if (accessDenied(attendanceResult)) setAttendance(null); }
    if (leaveResult.status === 'fulfilled') {
      try { setLeave(leaveData(leaveResult.value)); } catch { failed = true; }
    } else { failed = true; if (accessDenied(leaveResult)) setLeave(null); }
    if (refreshLookup) {
      if (accessResult.status === 'fulfilled' && accessResult.value) {
        setAccess(accessResult.value);
        permissionFetchedAt.current.lookup = Date.now();
      } else { failed = true; if (accessDenied(accessResult)) setAccess(null); }
    }
    if (refreshWork) {
      if (workAccessResult.status === 'fulfilled' && workAccessResult.value?.success && workAccessResult.value.data) {
        setWorkAccess(workAccessResult.value.data);
        permissionFetchedAt.current.work = Date.now();
      } else { failed = true; if (accessDenied(workAccessResult)) setWorkAccess(null); }
    }
    if (tasksResult.status === 'fulfilled' && tasksResult.value.success && tasksResult.value.data) setTaskCount(tasksResult.value.data.pagination.totalItems);
    else { failed = true; if (accessDenied(tasksResult)) setTaskCount(null); }
    if (refreshAi) {
      if (aiResult.status === 'fulfilled' && aiResult.value?.success) { setCanUseAi(true); permissionFetchedAt.current.ai = Date.now(); }
      else if (accessDenied(aiResult)) { setCanUseAi(false); permissionFetchedAt.current.ai = Date.now(); }
    }
    loaded.current = true;
    setPartialFailure(failed);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(useCallback(() => {
    void loadData();
    return () => { requestId.current += 1; };
  }, [loadData]));

  const shortcuts: Shortcut[] = [
    ...(canViewLeads ? [{ label: 'Cơ hội bán hàng', icon: 'briefcase-outline' as const, href: '/leads' as Href }] : []),
    ...(canUseAi ? [{ label: 'Trợ lý AI', icon: 'sparkles-outline' as const, href: '/assistant' as Href }] : []),
    { label: 'Nộp đơn nghỉ', icon: 'calendar-outline', href: '/leave/create' },
    { label: 'Bảng công của tôi', icon: 'calendar-number-outline', href: '/attendance/history' },
    ...(leave?.canApprove ? [{ label: 'Duyệt đơn', icon: 'checkmark-done-outline' as const, href: '/leave/approvals' as Href, badge: leave.approvalPending }] : []),
    ...(access?.contracts ? [{ label: 'Hợp đồng', icon: 'document-text-outline' as const, href: { pathname: '/lookup', params: { tab: 'contracts' } } as Href }] : []),
    ...(access?.customers ? [{ label: 'Khách hàng', icon: 'business-outline' as const, href: { pathname: '/lookup', params: { tab: 'customers' } } as Href }] : []),
    ...(workAccess && Object.values(workAccess).some(Boolean) ? [{ label: 'Công việc', icon: 'checkbox-outline' as const, href: '/(tabs)/tasks' as Href }] : []),
  ];
  const metrics = [
    { label: 'Phép khả dụng', value: leave ? `${leave.balance.available} ngày` : '—', icon: 'calendar-clear-outline' as const, href: '/leave' as Href },
    { label: leave?.canApprove ? 'Đơn cần duyệt' : 'Đơn nháp', value: leave ? `${leave.canApprove ? leave.approvalPending : leave.draftCount} đơn` : '—', icon: 'hourglass-outline' as const, href: (leave?.canApprove ? '/leave/approvals' : '/leave') as Href },
    { label: 'Phép đang giữ', value: leave ? `${leave.pendingDays} ngày` : '—', icon: 'time-outline' as const, href: '/leave' as Href },
    ...(workAccess?.mine ? [{ label: 'Công việc được giao', value: taskCount === null ? '—' : `${taskCount} việc`, icon: 'list-outline' as const, href: '/(tabs)/tasks' as Href }] : []),
  ];
  const attendanceAction = attendance?.nextAction === 'checkout' ? 'Kết thúc ca làm' : attendance?.nextAction === 'checkin' ? 'Bắt đầu ca làm' : 'Xem chấm công';
  const initials = user?.name?.trim().split(/\s+/).map(part => part[0]).slice(-2).join('').toUpperCase() || 'NV';

  return <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.attendanceSurface }]} edges={['top']}>
    <View style={[styles.header, { backgroundColor: theme.background, borderBottomColor: theme.attendanceBorder }]}>
      <View style={styles.headerTitle}><Ionicons name="grid-outline" size={19} color={BrandColors.primary} />
        <Text style={[styles.headerText, { color: theme.text }]}>Tổng quan</Text></View>
      <NotificationButton />
    </View>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void loadData(true); }} tintColor={BrandColors.primary} colors={[BrandColors.primary]} />}>
      <NotificationPermission errorsOnly />
      <Pressable accessibilityRole="button" accessibilityLabel="Xem hồ sơ của tôi" onPress={() => router.push('/(tabs)/profile')}
        style={[styles.profileCard, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
        <View style={[styles.avatar, { backgroundColor: theme.brandSurface }]}>
          {avatar ? <Image source={{ uri: avatar }} style={styles.avatarImage} /> : <Text style={styles.initials}>{initials}</Text>}
        </View>
        <View style={styles.profileText}>
          <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>{user?.name || 'Nhân viên'}</Text>
          <Text style={styles.position} numberOfLines={1}>{user?.position || user?.role || 'Nhân viên'}</Text>
          <Text style={[styles.department, { color: theme.textSecondary }]} numberOfLines={1}>{user?.department || 'Xem hồ sơ cá nhân'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={17} color={theme.textSecondary} />
      </Pressable>

      <View style={[styles.attendanceCard, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
        <View style={styles.attendanceTop}>
          <View style={[styles.statusPill, { backgroundColor: attendance?.isLate ? theme.warningSurface : theme.brandSurface }]}>
            <Ionicons name="ellipse" size={7} color={attendance?.isLate ? theme.warning : BrandColors.primary} />
            <Text style={[styles.statusText, { color: attendance?.isLate ? theme.warning : BrandColors.primary }]}>{attendanceTodayLabel(attendance)}</Text>
          </View>
          <Text style={[styles.date, { color: theme.textSecondary }]}>{attendance ? attendanceDate(attendance.date) : 'Hôm nay'}</Text>
        </View>
        <View style={styles.attendanceTimes}>
          <View style={styles.attendanceTime}><Ionicons name="log-in-outline" size={15} color={BrandColors.primary} />
            <Text style={[styles.timeLabel, { color: theme.textSecondary }]}>Vào</Text>
            <Text style={[styles.timeValue, { color: theme.text }]}>{attendanceTime(attendance?.checkInTime)}</Text></View>
          <View style={styles.attendanceTime}><Ionicons name="log-out-outline" size={15} color={BrandColors.primary} />
            <Text style={[styles.timeLabel, { color: theme.textSecondary }]}>Ra</Text>
            <Text style={[styles.timeValue, { color: theme.text }]}>{attendanceTime(attendance?.checkOutTime)}</Text></View>
          <View style={styles.attendanceTime}><Ionicons name="timer-outline" size={15} color={BrandColors.primary} />
            <Text style={[styles.timeLabel, { color: theme.textSecondary }]}>Công</Text>
            <Text style={[styles.timeValue, { color: theme.text }]}>{attendance ? `${attendance.workHours} giờ` : '—'}</Text></View>
        </View>
        <Pressable accessibilityRole="button" onPress={() => router.push('/(tabs)/attendance')}
          style={({ pressed }) => [styles.attendanceButton, { backgroundColor: pressed ? BrandColors.primaryPressed : BrandColors.primary }]}>
          <Ionicons name="finger-print-outline" size={17} color={BrandColors.onPrimary} />
          <Text style={styles.attendanceButtonText}>{attendanceAction}</Text>
        </Pressable>
      </View>

      {leave?.canApprove && leave.approvalPending > 0 ? <Pressable accessibilityRole="button" accessibilityLabel={`${leave.approvalPending} đơn nghỉ cần duyệt, xem ngay`}
        onPress={() => router.push('/leave/approvals')} style={[styles.alert, { backgroundColor: theme.dangerSurface, borderColor: theme.dangerBorder }]}>
        <View style={[styles.alertIcon, { backgroundColor: theme.dangerIconSurface }]}><Ionicons name="alert-circle-outline" size={20} color={theme.error} /></View>
        <View style={styles.alertText}><Text style={[styles.alertTitle, { color: theme.error }]}>Cần xử lý ngay</Text>
          <Text style={[styles.alertDescription, { color: theme.textSecondary }]}>{leave.approvalPending} đơn nghỉ phép đang chờ duyệt</Text></View>
        <Text style={[styles.alertLink, { color: theme.error }]}>Xem ngay</Text>
      </Pressable> : null}

      <Text style={[styles.sectionTitle, { color: theme.text }]}>Chỉ số cá nhân</Text>
      <View style={styles.metricGrid}>{metrics.map(metric => <Pressable key={metric.label} accessibilityRole="button" accessibilityLabel={`${metric.label}: ${metric.value}`}
        onPress={() => router.push(metric.href)} style={({ pressed }) => [styles.metricCard, { backgroundColor: pressed ? theme.pressedCardSurface : theme.background, borderColor: pressed ? theme.pressedCardBorder : theme.attendanceBorder }, pressed && styles.pressedCard]}>
        <View style={styles.metricTop}><Text style={[styles.metricLabel, { color: theme.textSecondary }]}>{metric.label}</Text>
          <View style={[styles.metricIcon, { backgroundColor: theme.brandSurface }]}><Ionicons name={metric.icon} size={16} color={BrandColors.primary} /></View></View>
        <Text style={[styles.metricValue, { color: theme.text }]}>{metric.value}</Text>
      </Pressable>)}</View>

      <Pressable accessibilityRole="button" accessibilityLabel="Lịch trình hôm nay, xem lịch tháng" onPress={() => router.push('/calendar' as Href)}
        style={({ pressed }) => [styles.calendarCard, { backgroundColor: pressed ? theme.pressedCardSurface : theme.background, borderColor: theme.attendanceBorder }]}>
        <View style={styles.calendarHeading}>
          <View style={[styles.metricIcon, { backgroundColor: theme.brandSurface }]}><Ionicons name="calendar-outline" size={16} color={BrandColors.primary} /></View>
          <Text style={[styles.calendarTitle, { color: theme.text }]}>Lịch trình hôm nay</Text>
          <Ionicons name="chevron-forward" size={17} color={theme.textSecondary} />
        </View>
        {todayAgenda === undefined ? <ActivityIndicator accessibilityLabel="Đang tải lịch hôm nay" color={BrandColors.primary} /> :
          !todayAgenda?.length ? <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{todayAgenda === null ? 'Chưa tải được lịch hôm nay.' : 'Không có lịch hôm nay.'}</Text> :
            todayAgenda.map(item => <View key={item.key} style={styles.calendarItem}>
              <View style={[styles.calendarDot, { backgroundColor: theme[calendarCategory[item.category].color] }]} />
              <Text numberOfLines={2} style={[styles.calendarItemText, { color: theme.text }]}>{item.title}</Text>
            </View>)}
      </Pressable>

      <Text style={[styles.sectionTitle, { color: theme.text }]}>Lối tắt chức năng</Text>
      {loading ? <ActivityIndicator style={styles.loading} color={BrandColors.primary} /> : null}
      <View style={styles.shortcutGrid}>{shortcuts.map(shortcut => <Pressable key={shortcut.label} accessibilityRole="button"
        accessibilityLabel={shortcut.badge ? `${shortcut.label}, ${shortcut.badge} chưa xử lý` : shortcut.label}
        onPress={() => router.push(shortcut.href)} style={({ pressed }) => [styles.shortcutCard, { backgroundColor: pressed ? theme.pressedCardSurface : theme.background, borderColor: pressed ? theme.pressedCardBorder : theme.attendanceBorder }, pressed && styles.pressedCard]}>
        <View style={[styles.shortcutIcon, { backgroundColor: theme.shortcutIconSurface }]}><Ionicons name={shortcut.icon} size={21} color={theme.shortcutIcon} /></View>
        {shortcut.badge ? <View style={[styles.badge, { backgroundColor: theme.unreadBadge }]}><Text style={styles.badgeText}>{shortcut.badge > 99 ? '99+' : shortcut.badge}</Text></View> : null}
        <Text style={[styles.shortcutText, { color: theme.text }]} numberOfLines={2}>{shortcut.label}</Text>
      </Pressable>)}</View>
      {!loading && partialFailure ? <Text style={[styles.feedback, { color: theme.textSecondary }]}>Một số dữ liệu chưa cập nhật được. Kéo xuống để thử lại.</Text> : null}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: { height: 52, paddingHorizontal: Spacing.three, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1 },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  headerText: { fontSize: 17, fontWeight: '700' },
  content: { padding: Spacing.three, paddingBottom: Spacing.five, gap: 10 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, borderWidth: 1, borderRadius: 15 },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: 52, height: 52, borderRadius: 26 },
  initials: { color: BrandColors.primary, fontSize: 19, fontWeight: '700' },
  profileText: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 15, fontWeight: '700' },
  position: { color: BrandColors.primary, fontSize: 12, fontWeight: '600' },
  department: { fontSize: 11 },
  attendanceCard: { borderTopWidth: 3, borderWidth: 1, borderTopColor: BrandColors.primary, borderRadius: 15, padding: 12, gap: 12 },
  attendanceTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 5 },
  statusText: { fontSize: 11, fontWeight: '700' },
  date: { fontSize: 11 },
  attendanceTimes: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  attendanceTime: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  timeLabel: { fontSize: 10 },
  timeValue: { fontSize: 11, fontWeight: '700' },
  attendanceButton: { alignSelf: 'flex-start', minHeight: 38, borderRadius: 8, paddingHorizontal: 14, flexDirection: 'row', gap: 6, alignItems: 'center' },
  attendanceButtonText: { color: BrandColors.onPrimary, fontSize: 12, fontWeight: '700' },
  alert: { minHeight: 64, borderWidth: 1, borderRadius: 13, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 9 },
  alertIcon: { width: 33, height: 33, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  alertText: { flex: 1, minWidth: 0, gap: 2 },
  alertTitle: { fontSize: 12, fontWeight: '700' },
  alertDescription: { fontSize: 10, lineHeight: 14 },
  alertLink: { fontSize: 11, fontWeight: '700' },
  sectionTitle: { marginTop: 7, fontSize: 15, fontWeight: '700' },
  calendarCard: { borderWidth: 1, borderRadius: 15, padding: 12, gap: 8 },
  calendarHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  calendarTitle: { fontSize: 14, fontWeight: '700', flex: 1 },
  calendarItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  calendarDot: { width: 6, height: 6, borderRadius: 3 },
  calendarItemText: { fontSize: 13, flex: 1 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  metricCard: { width: '48.8%', minHeight: 92, borderWidth: 1, borderRadius: 13, padding: 11, justifyContent: 'space-between' },
  metricTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  metricLabel: { flex: 1, fontSize: 11, lineHeight: 15 },
  metricIcon: { width: 25, height: 25, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  metricValue: { fontSize: 19, fontWeight: '700' },
  shortcutGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', columnGap: '2.3%', rowGap: 8 },
  shortcutCard: { width: '31.8%', minHeight: 89, borderWidth: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 4 },
  pressedCard: { transform: [{ scale: 0.97 }] },
  shortcutIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  shortcutText: { fontSize: 11, lineHeight: 14, fontWeight: '700', textAlign: 'center' },
  badge: { position: 'absolute', top: 5, right: 5, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: BrandColors.onPrimary, fontSize: 9, fontWeight: '700' },
  loading: { margin: Spacing.two },
  feedback: { textAlign: 'center', fontSize: 11, paddingVertical: Spacing.two },
});
