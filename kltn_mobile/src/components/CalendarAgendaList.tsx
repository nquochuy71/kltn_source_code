import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { LeadCard } from '@/components/lead-ui';
import { useTheme } from '@/hooks/use-theme';
import { notificationWebUrl } from '@/services/notification.service';
import { calendarDateLabel } from '@/utils/calendar';
import type { CalItem, CalendarEventInput } from '@/utils/types';
import { calendarCategory } from './CalendarMonthGrid';

export const calendarKindLabels: Record<CalendarEventInput['kind'], string> = {
  EVENT: 'Cuộc hẹn / Họp', REMINDER: 'Nhắc hạn nộp', TODO: 'Việc cần nhớ',
};

function openCalendarSource(item: CalItem) {
  const task = /^\/tasks\/([\w-]+)$/.exec(item.link);
  const contract = /^\/contracts\/([\w-]+)$/.exec(item.link);
  if (task) router.push({ pathname: '/tasks/[id]', params: { id: task[1] } });
  else if (contract) router.push({ pathname: '/lookup/contracts/[id]', params: { id: contract[1] } });
  else if (item.leaveRequestId) router.push({ pathname: '/leave/[id]', params: { id: item.leaveRequestId } });
  else if (item.category === 'leave') router.push('/leave');
  else {
    const url = notificationWebUrl(item.link);
    if (url) void Linking.openURL(url).catch(() => Alert.alert('Không thể mở liên kết'));
  }
}

export function CalendarAgendaList({ items, date, today }: {
  items: CalItem[]; date: string; today: string;
}) {
  const theme = useTheme();
  return <View style={styles.list}>
    <View style={styles.heading}>
      <View style={styles.headingCopy}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{date === today ? 'Lịch trình hôm nay' : calendarDateLabel(date, true)}</Text>
        <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{calendarDateLabel(date)} · {items.length} mục</Text>
      </View>
    </View>
    {items.length === 0 && <LeadCard icon="calendar-clear-outline" title="Không có lịch trong ngày">
      <Text style={{ color: theme.textSecondary }}>Chọn ngày khác hoặc đổi bộ lọc để xem thêm.</Text>
    </LeadCard>}
    {items.map(item => {
      const category = calendarCategory[item.category];
      const event = item.category === 'event';
      const label = event && item.eventKind ? calendarKindLabels[item.eventKind] : category.label;
      const source = event ? (item.canEdit ? 'Chi tiết và chỉnh sửa' : 'Chi tiết sự kiện') :
        item.category === 'invoice' || item.category === 'holiday' ? 'Mở trên Web' :
          item.category === 'leave' && !item.leaveRequestId ? 'Mở phân hệ nghỉ phép' : 'Mở chi tiết';
      return <Pressable key={item.key} accessibilityRole="button" accessibilityHint={source}
        onPress={() => {
          if (event && item.eventId) router.push({ pathname: '/calendar/event-modal', params: { id: item.eventId } } as Href);
          else openCalendarSource(item);
        }}
        style={({ pressed }) => [styles.item, { backgroundColor: pressed ? theme.pressedCardSurface : theme.background, borderColor: theme.attendanceBorder }]}>
        <View style={[styles.icon, { backgroundColor: theme[category.surface] }]}><Ionicons name={category.icon} size={19} color={theme[category.color]} /></View>
        <View style={styles.itemContent}>
          <Text style={[styles.tag, { color: theme[category.color] }]}>{label}{event ? '' : ' · Từ hệ thống'}</Text>
          <Text style={[styles.itemTitle, { color: theme.text }]}>{item.title}</Text>
          {item.sub && <Text numberOfLines={2} style={[styles.sub, { color: theme.textSecondary }]}>{item.sub}</Text>}
          {!!item.endDate && item.endDate !== item.date && <Text style={[styles.sub, { color: theme.textSecondary }]}>
            {calendarDateLabel(item.date)} – {calendarDateLabel(item.endDate)}
          </Text>}
        </View>
        <Ionicons name={source === 'Mở trên Web' ? 'open-outline' : 'chevron-forward'} size={17} color={theme.textSecondary} />
      </Pressable>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4, marginBottom: 2 },
  headingCopy: { flex: 1, gap: 2 },
  title: { fontSize: 18, fontWeight: '800', textTransform: 'capitalize' },
  item: { flexDirection: 'row', alignItems: 'center', padding: 11, gap: 10, borderWidth: 1, borderRadius: 15 },
  icon: { width: 38, height: 38, borderRadius: 11, justifyContent: 'center', alignItems: 'center', alignSelf: 'flex-start' },
  itemContent: { flex: 1, minWidth: 0, gap: 3 },
  tag: { fontSize: 11, fontWeight: '700' },
  itemTitle: { fontSize: 14, fontWeight: '700', lineHeight: 19 },
  sub: { fontSize: 12, lineHeight: 17 },
});
