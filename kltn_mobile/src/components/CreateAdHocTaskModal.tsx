import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isAxiosError } from 'axios';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { taskService } from '@/services/task.service';
import type { ApiResponse } from '@/utils/types';

type Options = NonNullable<Awaited<ReturnType<typeof taskService.getCreateOptions>>['data']>;
type Step = { id: number; title: string; isGate: boolean; requiresReview: boolean };
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const todayInVietnam = () => new Date(Math.floor((Date.now() + 7 * 3600000) / 86400000) * 86400000);
const dayOffset = (date: Date, days: number) => new Date(date.getTime() + days * 86400000);

export function CreateAdHocTaskModal({ options, onClose, onCreated }: {
  options: Options; onClose: () => void; onCreated: () => void;
}) {
  const theme = useTheme();
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [calendarMonth, setCalendarMonth] = useState<Date>();
  const [note, setNote] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerQuery, setCustomerQuery] = useState('');
  const [isSelfAssigned, setSelfAssigned] = useState(true);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nextId = useRef(0);
  const submitting = useRef(false);
  const addStep = () => {
    const id = nextId.current++;
    setSteps(items => [...items, { id, title: '', isGate: false, requiresReview: false }]);
  };
  const updateStep = (id: number, patch: Partial<Step>) =>
    setSteps(items => items.map(item => item.id === id ? { ...item, ...patch } : item));

  const submit = async () => {
    if (submitting.current) return;
    if (!title.trim() || steps.some(step => !step.title.trim())) {
      setError('Nhập tiêu đề công việc và tên của từng bước.');
      return;
    }
    if (!isSelfAssigned && !assigneeIds.length) {
      setError('Chọn ít nhất một người nhận việc.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await taskService.createAdHocTask({
        title, dueAt: dueAt.trim() || null, note, customerId,
        isSelfAssigned, assigneeIds: isSelfAssigned ? [] : assigneeIds,
        steps: steps.map(step => ({
          title: step.title, isGate: step.isGate, requiresReview: !isSelfAssigned && step.requiresReview,
        })),
      });
      if (!result.success) throw new Error(result.error?.message ?? 'Không thể tạo công việc.');
      onCreated();
    } catch (cause) {
      setError(isAxiosError<ApiResponse>(cause)
        ? cause.response?.data?.error?.message ?? 'Không thể kết nối máy chủ.'
        : cause instanceof Error ? cause.message : 'Không thể tạo công việc.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const input = [styles.input, { borderColor: theme.border, color: theme.text }];
  const text = { color: theme.text };
  const muted = { color: theme.textSecondary };
  const choice = (label: string, selected: boolean, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      style={[styles.choice, { borderColor: selected ? BrandColors.primary : theme.border, backgroundColor: selected ? theme.brandSurface : theme.background }]}>
      <Text style={text}>{label}</Text>
    </Pressable>
  );
  const customer = options.customers.find(item => item.id === customerId);
  const customers = options.customers.filter(item => item.name.toLocaleLowerCase().includes(customerQuery.trim().toLocaleLowerCase())).slice(0, 8);
  const today = todayInVietnam();
  const quickDates = [
    ['Hôm nay', today],
    ['Ngày mai', dayOffset(today, 1)],
    ['Cuối tuần này', dayOffset(today, (7 - today.getUTCDay()) % 7)],
    ['Cuối tháng', new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0))],
  ] as const;
  const year = calendarMonth?.getUTCFullYear() ?? today.getUTCFullYear();
  const month = calendarMonth?.getUTCMonth() ?? today.getUTCMonth();
  const calendarDays = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const calendarOffset = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;

  return <Modal animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={[styles.header, { borderBottomColor: theme.attendanceBorder }]}>
        <Ionicons name="clipboard-outline" size={19} color={BrandColors.primary} />
        <Text style={[styles.heading, text]}>Tạo việc tự do</Text>
        <Pressable accessibilityRole="button" disabled={busy} onPress={onClose}><Text style={muted}>Đóng</Text></Pressable>
      </View>
      <ScrollView style={{ backgroundColor: theme.attendanceSurface }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.label, text]}>Tiêu đề công việc</Text>
        <TextInput accessibilityLabel="Tiêu đề công việc" style={input} value={title} onChangeText={setTitle} />
        <Text style={[styles.label, text]}>Quản lý công việc</Text>
        <Text style={muted}>Bạn là người quản lý công việc này.</Text>
        <Text style={[styles.label, text]}>Người nhận việc</Text>
        <View style={styles.row}>
          {choice('Tự giao', isSelfAssigned, () => setSelfAssigned(true))}
          {options.staff.length > 0 && choice('Giao cho nhân sự', !isSelfAssigned, () => setSelfAssigned(false))}
        </View>
        {!isSelfAssigned && <View style={styles.row}>{options.staff.map(person => (
          <View key={person.id}>{choice(person.name, assigneeIds.includes(person.id), () =>
            setAssigneeIds(current => current.includes(person.id) ? current.filter(id => id !== person.id) : [...current, person.id]))}</View>
        ))}</View>}
        <Text style={[styles.label, text]}>Khách hàng (tùy chọn)</Text>
        {customer ? choice(customer.name + ' · Bỏ chọn', true, () => setCustomerId(null)) : <>
          <TextInput accessibilityLabel="Tìm khách hàng" style={input} placeholder="Tìm theo tên" placeholderTextColor={theme.textSecondary} value={customerQuery} onChangeText={setCustomerQuery} />
          {!!customerQuery.trim() && <View style={styles.row}>{customers.map(item => (
            <View key={item.id}>{choice(item.name, false, () => setCustomerId(item.id))}</View>
          ))}</View>}
        </>}
        <Text style={[styles.label, text]}>Hạn hoàn thành (tùy chọn)</Text>
        <View style={styles.row}>{quickDates.map(([label, day]) => <View key={label}>
          {choice(label, dueAt === dateKey(day), () => { setDueAt(dateKey(day)); setCalendarMonth(undefined); })}
        </View>)}
          {choice('Chọn ngày', !!calendarMonth, () => setCalendarMonth(previous => previous ? undefined : dueAt ? new Date(dueAt) : today))}
        </View>
        {!!dueAt && <View style={styles.line}>
          <Text style={text}>{dueAt.split('-').reverse().join('/')}</Text>
          <Pressable accessibilityRole="button" onPress={() => setDueAt('')}><Text style={muted}>Bỏ hạn</Text></Pressable>
        </View>}
        {calendarMonth && <View style={[styles.step, { borderColor: theme.border }]}>
          <View style={styles.line}>
            <Pressable hitSlop={12} accessibilityRole="button" accessibilityLabel="Tháng trước" onPress={() => setCalendarMonth(new Date(Date.UTC(year, month - 1, 1)))}>
              <Ionicons name="chevron-back" size={22} color={theme.text} />
            </Pressable>
            <Text style={text}>Tháng {month + 1}/{year}</Text>
            <Pressable hitSlop={12} accessibilityRole="button" accessibilityLabel="Tháng sau" onPress={() => setCalendarMonth(new Date(Date.UTC(year, month + 1, 1)))}>
              <Ionicons name="chevron-forward" size={22} color={theme.text} />
            </Pressable>
          </View>
          <View style={styles.calendar}>
            {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(label => <Text key={label} style={[styles.calendarLabel, muted]}>{label}</Text>)}
            {Array.from({ length: calendarOffset }, (_, i) => <View key={`blank-${i}`} style={styles.calendarDay} />)}
            {Array.from({ length: calendarDays }, (_, i) => {
              const key = dateKey(new Date(Date.UTC(year, month, i + 1)));
              return <Pressable key={key} style={[styles.calendarDay, { backgroundColor: dueAt === key ? theme.brandSurface : theme.background }]}
                accessibilityRole="button" accessibilityLabel={key.split('-').reverse().join('/')} accessibilityState={{ selected: dueAt === key }}
                onPress={() => { setDueAt(key); setCalendarMonth(undefined); }}><Text style={text}>{i + 1}</Text></Pressable>;
            })}
          </View>
        </View>}
        <Text style={[styles.label, text]}>Ghi chú</Text>
        <TextInput accessibilityLabel="Ghi chú" style={input} multiline value={note} onChangeText={setNote} />
        <Text style={[styles.heading, text]}>Các bước thực hiện</Text>
        <Text style={muted}>Hoàn thành bước khóa để mở các bước sau. {isSelfAssigned ? 'QC chỉ áp dụng khi giao cho nhân sự khác.' : 'Người giao việc duyệt các bước có QC.'}</Text>
        {steps.map((step, index) => <View key={step.id} style={[styles.step, { borderColor: theme.attendanceBorder, backgroundColor: theme.background }]}>
          <View style={styles.line}>
            <Text style={[styles.label, text]}>Bước {index + 1}</Text>
            <Pressable accessibilityRole="button" onPress={() => setSteps(items => items.filter(item => item.id !== step.id))}><Text style={{ color: theme.error }}>Xóa bước</Text></Pressable>
          </View>
          <TextInput accessibilityLabel={`Tên bước ${index + 1}`} style={input} maxLength={300} value={step.title} onChangeText={value => updateStep(step.id, { title: value })} />
          <View style={styles.line}><Text style={text}>Bước khóa</Text><Switch accessibilityLabel={`Bước khóa, bước ${index + 1}`} value={step.isGate} onValueChange={isGate => updateStep(step.id, { isGate })} /></View>
          <View style={styles.line}><Text style={isSelfAssigned ? muted : text}>Cần duyệt QC</Text><Switch accessibilityLabel={`Cần duyệt QC, bước ${index + 1}`} disabled={isSelfAssigned} value={!isSelfAssigned && step.requiresReview} onValueChange={requiresReview => updateStep(step.id, { requiresReview })} /></View>
        </View>)}
        {steps.length < 40 && <Pressable accessibilityRole="button" onPress={addStep}
          style={[styles.choice, { borderColor: theme.border, backgroundColor: theme.background }]}>
          <Text style={text}>Thêm bước</Text>
        </Pressable>}
        {!!error && <Text accessibilityRole="alert" style={{ color: theme.error }}>{error}</Text>}
      </ScrollView>
      <View style={[styles.footer, { borderTopColor: theme.border }]}>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void submit()} style={[styles.submit, { opacity: busy ? 0.65 : 1 }]}>
          <Text style={{ color: BrandColors.onPrimary, fontWeight: '700' }}>{busy ? 'Đang tạo…' : 'Tạo công việc'}</Text>
        </Pressable>
      </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16, borderBottomWidth: 1 },
  heading: { fontSize: 17, fontWeight: '700', flexGrow: 1 },
  content: { padding: 16, gap: 10 },
  label: { fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 10, minHeight: 44, paddingHorizontal: 12, paddingVertical: 9 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  calendar: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarDay: { width: '14.28%', minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  calendarLabel: { width: '14.28%', textAlign: 'center', paddingVertical: 8 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  choice: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' },
  step: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  footer: { borderTopWidth: 1, padding: 12 },
  submit: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: BrandColors.primary },
});
