import { useCallback, useMemo, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarAgendaList } from '@/components/CalendarAgendaList';
import { CalendarCategoryChips } from '@/components/CalendarCategoryChips';
import { CalendarMonthGrid } from '@/components/CalendarMonthGrid';
import { LeadButton, LeadInput } from '@/components/lead-ui';
import { ProfileFeedback, ProfilePage } from '@/components/profile-ui';
import { BrandColors } from '@/constants/theme';
import { calendarService } from '@/services/calendar.service';
import { calendarGrid, calendarMonth, calendarToday, isCalendarDay, itemsOnDate } from '@/utils/calendar';
import { profileErrorMessage } from '@/utils/profile';
import type { CalCategory, CalendarFeed, CalendarScopeOption } from '@/utils/types';

export default function CalendarScreen() {
  const { date } = useLocalSearchParams<{ date?: string }>();
  // A returned event may be in a different month from the one originally opened.
  return <CalendarContent key={date ?? ''} initialDate={isCalendarDay(date) ? date : calendarToday()} />;
}

function CalendarContent({ initialDate }: { initialDate: string }) {
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState(initialDate);
  const [today, setToday] = useState(calendarToday);
  const [scope, setScope] = useState<CalendarScopeOption>();
  const [personalOnly, setPersonalOnly] = useState(false);
  const [hidden, setHidden] = useState<CalCategory[]>([]);
  const [search, setSearch] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [snapshot, setSnapshot] = useState<{ key: string; data?: CalendarFeed; error?: string }>();
  const [available, setAvailable] = useState<CalendarScopeOption[]>([]);
  const month = calendarMonth(selected);
  const days = useMemo(() => calendarGrid(month), [month]);
  const [from, to] = [days[0], days[days.length - 1]];
  const key = `${from}:${scope ?? ''}:${personalOnly}:${refresh}`;

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    setToday(calendarToday());
    void calendarService.getFeed({ from, to, scope, personalOnly }, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setAvailable(data.allowedScopes);
      setSnapshot({ key, data });
    }).catch(cause => {
      if (!controller.signal.aborted) setSnapshot({ key, error: profileErrorMessage(cause, 'Không thể tải lịch trình.') });
    });
    return () => controller.abort();
  }, [from, to, scope, personalOnly, key]));

  const data = snapshot?.key === key ? snapshot.data : undefined;
  const error = snapshot?.key === key ? snapshot.error : undefined;
  const query = search.trim().toLocaleLowerCase('vi');
  const visible = useMemo(() => (data?.items ?? []).filter(item => !hidden.includes(item.category) &&
    (!query || `${item.title} ${item.sub ?? ''}`.toLocaleLowerCase('vi').includes(query))), [data, hidden, query]);
  const dots = useMemo(() => new Map(days.map(day => [day, Array.from(new Set(visible.filter(item =>
    item.date <= day && (item.endDate ?? item.date) >= day).map(item => item.category)))])), [days, visible]);
  const onCreate = () => router.push({ pathname: '/calendar/event-modal', params: { date: selected } } as Href);
  const activeScope = scope && available.includes(scope) ? scope : available.at(-1);

  return <View style={styles.page}>
  <ProfilePage title="Lịch trình" icon="calendar-outline" back>
    {available.length > 0 && <View style={styles.scopes}>
      {available.filter(value => value !== 'MINE').map(value => <LeadButton key={value} chip
        icon={value === 'COMPANY' ? 'business-outline' : 'people-outline'} selected={!personalOnly && activeScope === value}
        label={value === 'COMPANY' ? 'Toàn công ty' : 'Nhóm phụ trách'}
        onPress={() => { setScope(value); setPersonalOnly(false); }} />)}
      <LeadButton chip icon="person-outline" label="Chỉ lịch cá nhân" selected={personalOnly} onPress={() => setPersonalOnly(value => !value)} />
    </View>}
    <CalendarMonthGrid month={month} today={today} selected={selected} dots={dots} onMonth={setSelected} onSelect={setSelected}
      onToday={() => setSelected(calendarToday())} />
    <CalendarCategoryChips hidden={hidden} onToggle={category => setHidden(previous =>
      previous.includes(category) ? previous.filter(value => value !== category) : [...previous, category])} />
    <LeadInput search label="Tìm trong lịch" placeholder="Tìm sự kiện hoặc công việc" value={search} onChangeText={setSearch} maxLength={100} />
    {error ? <>
      <ProfileFeedback message={error} error />
      <LeadButton label="Tải lại lịch" onPress={() => setRefresh(value => value + 1)} />
    </> : !data ? <ActivityIndicator accessibilityLabel="Đang tải lịch trình" color={BrandColors.primary} /> :
      <CalendarAgendaList items={itemsOnDate(visible, selected)} date={selected} today={today} />}
    <View style={styles.bottomSpace} />
  </ProfilePage>
  <Pressable accessibilityRole="button" accessibilityLabel="Thêm sự kiện" onPress={onCreate}
    style={({ pressed }) => [styles.fab, { bottom: insets.bottom + 16, backgroundColor: pressed ? BrandColors.primaryPressed : BrandColors.primary }]}>
    <Ionicons name="add" size={27} color={BrandColors.onPrimary} />
  </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  scopes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  bottomSpace: { height: 50 },
  fab: { position: 'absolute', right: 16, width: 52, height: 52, borderRadius: 17, alignItems: 'center', justifyContent: 'center', elevation: 3 },
});
