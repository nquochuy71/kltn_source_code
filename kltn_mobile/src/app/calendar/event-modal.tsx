import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { isAxiosError } from 'axios';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { CalendarMonthGrid } from '@/components/CalendarMonthGrid';
import { calendarKindLabels } from '@/components/CalendarAgendaList';
import { LeadButton, LeadCard, LeadInput } from '@/components/lead-ui';
import { ProfileFeedback, ProfileLoadState, ProfilePage } from '@/components/profile-ui';
import { useTheme } from '@/hooks/use-theme';
import { calendarService } from '@/services/calendar.service';
import { calendarAddDays, calendarAddMonths, calendarDate, calendarDateLabel, calendarMonth, calendarToday, isCalendarDay } from '@/utils/calendar';
import { profileErrorMessage } from '@/utils/profile';
import type { CalendarEventDetail, CalendarEventInput, CalendarFeed } from '@/utils/types';

const scopes = { PERSONAL: 'Cá nhân', DEPARTMENT: 'Phòng ban', COMPANY: 'Toàn công ty' };
const reminderOptions = [-1, 0, 1, 2, 3, 7];
const reminderLabel = (days: number) => days < 0 ? 'Không nhắc' : days === 0 ? 'Đúng ngày' : `Trước ${days} ngày`;

function initialForm(date: string, event?: CalendarEventDetail): CalendarEventInput {
  if (event) {
    const { title, kind, startDate, endDate, location, note, scope, departmentId, remindDaysBefore } = event;
    return { title, kind, startDate, endDate: endDate === startDate ? null : endDate,
      location: location ?? '', note: note ?? '', scope, departmentId, remindDaysBefore };
  }
  return { title: '', kind: 'EVENT', startDate: date, endDate: null, location: '', note: '', scope: 'PERSONAL', departmentId: null, remindDaysBefore: 1 };
}

export default function CalendarEventScreen() {
  const { id, date } = useLocalSearchParams<{ id?: string; date?: string }>();
  return <EventContent key={id ?? date ?? 'new'} id={id} date={isCalendarDay(date) ? date : calendarToday()} />;
}

function EventContent({ id, date }: { id?: string; date: string }) {
  const [snapshot, setSnapshot] = useState<{ feed: CalendarFeed; event?: CalendarEventDetail; attempt: number }>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    void Promise.all([
      calendarService.getFeed({ from: date, to: date, personalOnly: true }, controller.signal),
      id ? calendarService.getEvent(id, controller.signal) : undefined,
    ]).then(([feed, event]) => {
      if (!controller.signal.aborted) { setSnapshot({ feed, event, attempt }); setError(''); }
    }).catch(cause => {
      if (!controller.signal.aborted) { setSnapshot(undefined); setError(profileErrorMessage(cause, 'Không thể tải sự kiện.')); }
    });
    return () => controller.abort();
  }, [id, date, attempt]));
  const state = snapshot?.attempt === attempt ? snapshot : undefined;
  const reload = () => { setError(''); setAttempt(value => value + 1); };
  const title = !id ? 'Thêm sự kiện' : state?.event?.canEdit ? 'Chỉnh sửa sự kiện' : 'Chi tiết sự kiện';
  return state ? <EventForm title={title} date={date} {...state} reload={reload} /> :
    <ProfilePage title={title} icon="calendar-outline" back><ProfileLoadState loading={!error} error={error} retry={reload} /></ProfilePage>;
}

function EventForm({ title, date, feed, event, reload }: { title: string; date: string; feed: CalendarFeed; event?: CalendarEventDetail; reload: () => void }) {
  const theme = useTheme();
  const [form, setForm] = useState(() => initialForm(date, event));
  const [picker, setPicker] = useState<{ field: 'startDate' | 'endDate'; month: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const sending = useRef(false);
  const today = calendarToday();
  const readonly = Boolean(event && !event.canEdit);
  const canCompany = feed.allowedScopes.includes('COMPANY');
  const allowed = (Object.keys(scopes) as CalendarEventInput['scope'][]).filter(scope =>
    scope === 'PERSONAL' || (scope === 'COMPANY' ? canCompany : feed.departments.length > 0));
  const update = (patch: Partial<CalendarEventInput>) => setForm(value => ({ ...value, ...patch }));
  const openPicker = (field: 'startDate' | 'endDate') => setPicker({ field, month: calendarMonth(form[field] || form.startDate) });
  const presets = [
    ['Hôm nay', today],
    ['Ngày mai', calendarAddDays(today, 1)],
    ['Thứ Hai tới', calendarAddDays(today, (8 - calendarDate(today).getUTCDay()) % 7 || 7)],
    ['Cuối tháng', calendarAddDays(calendarAddMonths(calendarMonth(today), 1), -1)],
  ];

  const submit = async (remove = false) => {
    if (sending.current || readonly || conflict) return;
    if (!remove) {
      if (!form.title.trim()) { setError('Vui lòng nhập tiêu đề sự kiện.'); return; }
      if (form.endDate && form.endDate < form.startDate) { setError('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.'); return; }
      if (form.scope === 'DEPARTMENT' && !form.departmentId) { setError('Vui lòng chọn phòng ban.'); return; }
    }
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      if (event && remove) await calendarService.deleteEvent(event.id, event.revision);
      else if (event) await calendarService.updateEvent(event.id, event.revision, form);
      else await calendarService.createEvent(form);
      if (remove || (event && event.startDate === form.startDate)) router.back();
      else router.dismissTo(`/calendar?date=${form.startDate}` as Href);
    } catch (cause) {
      if (isAxiosError(cause) && [404, 409].includes(cause.response?.status ?? 0) && event) setConflict(true);
      setError(profileErrorMessage(cause, 'Chưa xác nhận được kết quả. Vui lòng tải lại lịch để kiểm tra.'));
    } finally { sending.current = false; setBusy(false); }
  };

  const confirmDelete = () => {
    if (Platform.OS === 'web') {
      if (globalThis.confirm('Xóa sự kiện này khỏi lịch trình?')) void submit(true);
    } else Alert.alert('Xóa sự kiện?', 'Sự kiện sẽ được gỡ khỏi lịch trình.', [
      { text: 'Hủy', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: () => void submit(true) },
    ]);
  };
  if (readonly && event) return <ProfilePage title={title} icon="calendar-outline" back><LeadCard accent title={event.title} icon="calendar-outline">
    <Text style={{ color: theme.textSecondary }}>{calendarKindLabels[event.kind]} · {scopes[event.scope]}{event.departmentName ? ` · ${event.departmentName}` : ''}</Text>
    <Text style={{ color: theme.text }}>{calendarDateLabel(event.startDate)}{event.endDate && event.endDate !== event.startDate ? ` – ${calendarDateLabel(event.endDate)}` : ''}</Text>
    <Text style={{ color: theme.textSecondary }}>Người tạo · {event.ownerName}</Text>
    {event.location && <Text style={{ color: theme.text }}>Địa điểm · {event.location}</Text>}
    {event.note && <Text style={{ color: theme.text }}>{event.note}</Text>}
  </LeadCard></ProfilePage>;

  return <ProfilePage title={title} icon="calendar-outline" back footer={<View style={styles.footer}>
    <ProfileFeedback error message={error} />
    {conflict && <LeadButton label="Tải lại sự kiện" icon="refresh" onPress={reload} />}
    <LeadButton label={busy ? 'Đang xử lý…' : 'Lưu sự kiện'} icon="checkmark" primary disabled={busy || conflict} onPress={() => void submit()} />
  </View>}>
    <LeadCard accent title="Thông tin sự kiện" icon="calendar-outline">
      <LeadInput label="Tiêu đề" value={form.title} onChangeText={title => update({ title })} placeholder="Nhập tiêu đề sự kiện" maxLength={200} editable={!busy} />
      <View style={styles.row}>
        {(Object.keys(calendarKindLabels) as CalendarEventInput['kind'][]).map(kind => <LeadButton key={kind} chip label={calendarKindLabels[kind]}
          selected={form.kind === kind} disabled={busy} onPress={() => update({ kind })} />)}
      </View>
      <LeadInput label="Địa điểm hoặc liên kết" value={form.location} onChangeText={location => update({ location })} maxLength={500} editable={!busy} />
      <LeadInput label="Ghi chú" multiline value={form.note} onChangeText={note => update({ note })} maxLength={5000} editable={!busy} />
    </LeadCard>
    <LeadCard title="Ngày diễn ra" icon="today-outline">
      <View style={styles.row}>{presets.map(([label, startDate]) => <LeadButton key={label} chip label={label}
        selected={form.startDate === startDate} disabled={busy} onPress={() => { setPicker(undefined); update({ startDate }); }} />)}</View>
      <View style={styles.row}>
        <LeadButton icon="calendar-outline" label={calendarDateLabel(form.startDate)} onPress={() => openPicker('startDate')} disabled={busy} />
        <LeadButton icon="calendar-outline" label={form.endDate ? `Đến ${calendarDateLabel(form.endDate)}` : 'Thêm ngày kết thúc'} onPress={() => openPicker('endDate')} disabled={busy} />
        {form.endDate && <LeadButton icon="close" iconOnly label="Bỏ ngày kết thúc" onPress={() => update({ endDate: null })} disabled={busy} />}
      </View>
      {picker && <>
        <Text style={{ color: theme.textSecondary }}>{picker.field === 'startDate' ? 'Chọn ngày bắt đầu' : 'Chọn ngày kết thúc'}</Text>
        <CalendarMonthGrid month={picker.month} today={today} selected={form[picker.field] || form.startDate}
          onMonth={month => setPicker({ ...picker, month })}
          onSelect={value => { update({ [picker.field]: value }); setPicker(undefined); }} />
      </>}
      {!!form.endDate && form.endDate < form.startDate && <ProfileFeedback message="Ngày kết thúc phải sau hoặc bằng ngày bắt đầu." error />}
    </LeadCard>
    <LeadCard title="Phạm vi và nhắc lịch" icon="notifications-outline">
      <View style={styles.row}>{allowed.map(scope => <LeadButton key={scope} chip label={scopes[scope]}
        selected={form.scope === scope} disabled={busy} onPress={() => update({ scope, departmentId: scope === 'DEPARTMENT' ? feed.departments[0]?.id ?? null : null })} />)}</View>
      {form.scope === 'DEPARTMENT' && <View style={styles.row}>{feed.departments.map(department => <LeadButton key={department.id} chip label={department.name}
        selected={form.departmentId === department.id} disabled={busy} onPress={() => update({ departmentId: department.id })} />)}</View>}
      <Text style={{ color: theme.textSecondary }}>Nhắc qua thông báo lúc 07:00, giờ Việt Nam</Text>
      <View style={styles.row}>{[...new Set([...reminderOptions, form.remindDaysBefore])].map(days => <LeadButton key={days} chip label={reminderLabel(days)}
        selected={form.remindDaysBefore === days} disabled={busy} onPress={() => update({ remindDaysBefore: days })} />)}</View>
    </LeadCard>
    {event && <LeadButton label="Xóa sự kiện" icon="trash-outline" disabled={busy || conflict} onPress={confirmDelete} />}
  </ProfilePage>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  footer: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 6 },
});
