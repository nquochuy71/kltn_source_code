import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { isAxiosError } from 'axios';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { ProfileFeedback } from '@/components/profile-ui';
import { LeaveDateField } from '@/components/leave-date-field';
import { LeaveAttachment } from '@/components/leave-attachment';
import { LEAVE_PERIODS, LeaveButton, LeaveCard, LeavePage } from '@/components/leave-ui';
import { LeaveSelect } from '@/components/leave-select';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { leaveService } from '@/services/leave.service';
import { chatPickedFileSize, releaseChatFiles } from '@/services/chat-files';
import { leaveData, leaveError, leaveToday } from '@/utils/leave';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { ChatPickedFile, LeaveDraft, LeavePeriod, MyLeaveList } from '@/utils/types';

export default function CreateLeaveScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ draftId?: string }>();
  const [formId] = useState(() => params.draftId || `leave-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const draftId = useRef(formId);
  const [context, setContext] = useState<MyLeaveList | null>(null), [draft, setDraft] = useState<LeaveDraft | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [leaveType, setLeaveType] = useState(''), [startDate, setStartDate] = useState(leaveToday), [endDate, setEndDate] = useState(leaveToday), [reason, setReason] = useState('');
  const [period, setPeriod] = useState<LeavePeriod>('FULL_DAY'), [previewResult, setPreview] = useState<{ key: string; days?: number; error?: string; submissionError?: string | null }>({ key: '' });
  const previewKey = `${leaveType}:${startDate}:${endDate}:${period}`;
  const preview = previewResult.key === previewKey ? { ...previewResult, loading: false } : { loading: Boolean(startDate && endDate), days: undefined, error: undefined, submissionError: undefined };
  const previewError = preview.error || preview.submissionError;
  const previewValid = Boolean(startDate && endDate) && !preview.loading && !previewError && (preview.days ?? 0) > 0;
  const active = useRef(false), ticket = useRef(0), submitting = useRef(false), initialized = useRef(false);
  const load = useCallback(async (recover = false) => {
    const id = ++ticket.current, version = getAuthSessionVersion();
    // Returning to this mounted form refreshes policy/balances only. Rehydrate
    // fields and their revision on first open or explicit conflict recovery.
    const hydrate = !initialized.current || recover;
    setLoading(true); if (hydrate) setError('');
    try {
      const [data, saved] = await Promise.all([
        leaveService.getMine('ALL', 1, 1).then(leaveData),
        hydrate && (params.draftId || recover) ? leaveService.getDraft(draftId.current).then(leaveData).catch(cause => {
          if (recover && !params.draftId && isAxiosError(cause) && cause.response?.status === 404) return null;
          throw cause;
        }) : Promise.resolve(null),
      ]);
      if (!active.current || ticket.current !== id || version !== getAuthSessionVersion()) return;
      setContext(data);
      if (saved) {
        setDraft(saved); setLeaveType(saved.leaveTypeCode || ''); setStartDate(saved.startDate || ''); setEndDate(saved.endDate || ''); setReason(saved.reason); setPeriod(saved.period); setUncertain(false);
        setSubmitted(Boolean(saved.submittedRequestId)); if (saved.submittedRequestId) setNotice('Đơn đã được gửi.');
      } else if (!initialized.current) setLeaveType(data.leaveTypes[0]?.code || '');
      if (recover && !saved) { setDraft(null); setUncertain(false); setNotice('Chưa có bản nháp được lưu. Bạn có thể lưu hoặc gửi lại.'); }
      initialized.current = true;
    } catch (cause) { if (active.current && ticket.current === id && version === getAuthSessionVersion()) setError(leaveError(cause)); }
    finally { if (active.current && ticket.current === id) setLoading(false); }
  }, [params.draftId]);
  useFocusEffect(useCallback(() => { active.current = true; void load(); return () => { active.current = false; ticket.current++; }; }, [load]));
  useEffect(() => {
    if (!leaveType || !startDate || !endDate) return;
    let current = true; const version = getAuthSessionVersion();
    const timer = setTimeout(() => { void leaveService.preview(startDate, endDate, period, leaveType).then(leaveData).then(data => {
      if (current && version === getAuthSessionVersion()) setPreview({ key: previewKey, days: data.totalDays, submissionError: data.submissionError });
    }).catch(cause => { if (current && version === getAuthSessionVersion()) setPreview({ key: previewKey, error: leaveError(cause) }); }); }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [leaveType, startDate, endDate, period, previewKey]);

  const save = async () => {
    const version = getAuthSessionVersion();
    const saved = leaveData(await leaveService.saveDraft(draftId.current, { revision: draft?.revision ?? 0, leaveType: leaveType || null, startDate: startDate || null, endDate: endDate || null, period, reason }));
    if (version === getAuthSessionVersion()) setDraft(saved);
    return saved;
  };
  const run = async (operation: () => Promise<void>) => {
    if (submitting.current || uncertain) return;
    submitting.current = true; setBusy(true); setError(''); setNotice(''); const version = getAuthSessionVersion();
    try { await operation(); }
    catch (cause) {
      if (version !== getAuthSessionVersion()) return;
      if (isAxiosError(cause) && (!cause.response || cause.response.status >= 500 || cause.response.status === 409)) {
        setUncertain(true); setError('Chưa xác nhận được trạng thái mới nhất. Mở lại bản nháp để đối chiếu trước khi tiếp tục.');
      } else setError(leaveError(cause));
    } finally { submitting.current = false; if (version === getAuthSessionVersion()) setBusy(false); }
  };
  const submit = () => {
    if (disabled || !previewValid) return;
    if (!leaveType || !startDate || !endDate || reason.trim().length < 5) { setError('Chọn loại đơn, ngày nghỉ và nhập lý do ít nhất 5 ký tự.'); return; }
    const version = getAuthSessionVersion();
    void run(async () => {
      try {
        const result = await leaveService.create({ leaveType, startDate, endDate, period, reason: reason.trim(), draftId: draftId.current, draftRevision: draft?.revision ?? 0 }); leaveData(result);
        if (version === getAuthSessionVersion()) { setSubmitted(true); setNotice(result.message || 'Đã gửi đơn nghỉ phép.'); }
      } catch (cause) {
        if (!isAxiosError(cause) || cause.response?.status !== 422) throw cause;
        if (active.current && version === getAuthSessionVersion()) setPreview({ key: previewKey, days: preview.days, error: leaveError(cause) });
      }
    });
  };
  const chooseFiles = () => {
    const version = getAuthSessionVersion();
    void run(async () => {
      const picked = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png', 'image/jpeg'] });
      if (picked.canceled) return;
      const files: ChatPickedFile[] = picked.assets;
      try {
        if (!active.current || version !== getAuthSessionVersion()) return;
        if (files.length + (draft?.attachments.length ?? 0) > 5) throw new Error('Mỗi đơn được đính kèm tối đa 5 tệp.');
        for (const file of files) if (chatPickedFileSize(file) <= 0 || chatPickedFileSize(file) > 10 * 1024 * 1024) throw new Error('Mỗi tệp phải có dữ liệu và không vượt quá 10 MB.');
        let saved = await save();
        for (const file of files) {
          if (!active.current || version !== getAuthSessionVersion()) return;
          saved = leaveData(await leaveService.upload(saved.id, saved.revision, file));
          if (version === getAuthSessionVersion()) setDraft(saved);
        }
      } finally { releaseChatFiles(files); }
    });
  };
  const selected = context?.leaveTypes.find(type => type.code === leaveType);
  const reviewerName = selected?.approvalMode === 'TIME_OFF_OFFICER' ? selected.timeOffOfficerName : context?.reviewer?.name;
  const disabled = busy || loading || uncertain || submitted;
  const help = () => Alert.alert('Đơn nghỉ phép', 'Phép có thể đăng ký đã trừ phần đang giữ cho đơn chờ duyệt. Nghỉ nửa ngày áp dụng trong một ngày làm việc. Bạn có thể rút đơn đang chờ; đơn đã duyệt cần yêu cầu hủy và được chấp thuận trước khi hoàn phép. Bản nháp chỉ bạn nhìn thấy.');
  return <LeavePage title="Tạo đơn nghỉ phép" actions={<>
    <Pressable accessibilityRole="button" accessibilityLabel="Xem đơn của tôi" style={styles.iconButton} onPress={() => router.push('/leave' as Href)}><Ionicons name="time-outline" size={19} color={theme.textSecondary} /></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Hướng dẫn nghỉ phép" style={styles.iconButton} onPress={help}><Ionicons name="information-circle-outline" size={20} color={theme.textSecondary} /></Pressable>
  </>} footer={context ? uncertain ? <View style={styles.flex}><LeaveButton title="Mở lại bản nháp" onPress={() => { void load(true); }} /></View> : submitted ? <View style={styles.flex}><LeaveButton title="Xem đơn của tôi" onPress={() => router.dismissTo('/leave' as Href)} /></View> : <>
    <View style={styles.draftAction}><LeaveButton title="Lưu nháp" secondary disabled={disabled} busy={busy} onPress={() => { const version = getAuthSessionVersion(); void run(async () => { await save(); if (active.current && version === getAuthSessionVersion()) setNotice('Đã lưu bản nháp.'); }); }} /></View>
    <View style={styles.flex}><LeaveButton title="Gửi đơn nghỉ phép" icon="send" disabled={disabled || !selected || !previewValid} onPress={submit} /></View>
  </> : undefined}>
    {loading ? <ActivityIndicator color={BrandColors.primary} accessibilityLabel="Đang tải đơn nghỉ phép" /> : null}
    {context ? <>
      <LeaveCard title="Loại nghỉ phép *">
        <LeaveSelect label="Loại nghỉ phép" value={leaveType} options={context.leaveTypes.map(type => ({ value: type.code, label: type.label }))}
          disabled={disabled} onChange={value => { setLeaveType(value); setNotice(''); }} />
        {!context.leaveTypes.length ? <ProfileFeedback message="Chưa có loại đơn đang hoạt động. Vui lòng liên hệ nhân sự." /> : null}
        <Text style={[styles.label, { color: theme.text }]}>Hình thức nghỉ</Text>
        <View style={[styles.segment, { backgroundColor: theme.backgroundElement }]}>{LEAVE_PERIODS.map(item => <Pressable accessibilityRole="radio" key={item.value} accessibilityLabel={item.label}
          accessibilityState={{ selected: period === item.value, disabled }} disabled={disabled} onPress={() => { setPeriod(item.value); if (item.value !== 'FULL_DAY') setEndDate(startDate); setNotice(''); }}
          style={[styles.segmentItem, { borderColor: period === item.value ? BrandColors.primary : theme.backgroundElement, backgroundColor: period === item.value ? theme.background : theme.backgroundElement }]}>
          <Text style={[styles.segmentLabel, { color: period === item.value ? BrandColors.primary : theme.textSecondary }]}>{item.label}</Text>
          {item.detail ? <Text style={[styles.detail, { color: theme.textSecondary }]}>{item.detail}</Text> : null}
        </Pressable>)}</View>
        {selected ? <Text style={[styles.detail, { color: theme.textSecondary }]}>{selected.code === 'WFH' ? 'WFH cần đủ check-in và check-out để ghi nhận công.' : selected.deductAnnualLeave ? `Phép khả dụng của loại này: ${context.typeBalances?.find(item => item.code === selected.code)?.available ?? 0} ngày. Đơn chờ duyệt giữ phép; khoản cấp phải có hiệu lực trong ngày nghỉ.` : 'Loại đơn này không yêu cầu cấp phép.'}</Text> : null}
      </LeaveCard>
      <LeaveCard title="Người nhận duyệt">
        <Text style={[styles.detail, { color: theme.textSecondary }]}>{selected?.approvalMode === 'NO_VALIDATION'
          ? 'Loại đơn này tự ghi nhận, không cần người duyệt.'
          : reviewerName ? `Người duyệt: ${reviewerName}` : 'Chưa có người duyệt hợp lệ. Liên hệ nhân sự để thiết lập.'}</Text>
      </LeaveCard>
      <LeaveCard title="Thời gian nghỉ *">
        <View style={styles.dates}><LeaveDateField label="Từ ngày" value={startDate} onChange={value => { setStartDate(value); if (period !== 'FULL_DAY' || endDate < value) setEndDate(value); setNotice(''); }} disabled={disabled} />
          <LeaveDateField label="Đến ngày" value={endDate} onChange={value => { setEndDate(value); setNotice(''); }} disabled={disabled || period !== 'FULL_DAY'} /></View>
        <View style={[styles.totalBand, { backgroundColor: theme.brandSurface }]}><Ionicons name="calendar-outline" size={17} color={BrandColors.primary} />
          <Text style={[styles.detail, { color: BrandColors.primary, flex: 1 }]}>Theo lịch doanh nghiệp</Text>
          <Text accessibilityLiveRegion="polite" style={[styles.label, { color: BrandColors.primary }]}>{preview.loading ? 'Đang tính…' : preview.days !== undefined ? `Tổng cộng: ${preview.days.toLocaleString('vi-VN')} ngày` : 'Chọn ngày'}</Text></View>
        {previewError ? <ProfileFeedback message={previewError} error /> : null}
      </LeaveCard>
      <LeaveCard title="Lý do xin nghỉ *"><TextInput accessibilityLabel="Lý do xin nghỉ" value={reason} onChangeText={value => { setReason(value); setNotice(''); }} multiline maxLength={1000} editable={!disabled}
        placeholder="Nhập lý do (tối thiểu 5 ký tự)" placeholderTextColor={theme.textSecondary} style={[styles.reason, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]} />
        <Text style={[styles.label, { color: theme.text }]}>Tài liệu đính kèm (nếu có)</Text>
        {draft?.attachments.map(file => <LeaveAttachment key={file.id} file={file} disabled={disabled} onRemove={() => {
          const version = getAuthSessionVersion(); void run(async () => { const saved = leaveData(await leaveService.removeAttachment(file.id, draft.revision)); if (version === getAuthSessionVersion()) setDraft(saved); });
        }} />)}
        <Pressable accessibilityRole="button" accessibilityLabel="Chọn tài liệu đính kèm" disabled={disabled || (draft?.attachments.length ?? 0) >= 5} onPress={chooseFiles} style={[styles.upload, { borderColor: theme.border, backgroundColor: theme.attendanceSurface }]}>
          <View style={[styles.uploadIcon, { backgroundColor: theme.brandSurface }]}><Ionicons name="document-attach-outline" size={21} color={BrandColors.primary} /></View>
          <Text style={[styles.uploadText, { color: theme.text }]}>Nhấn để tải tệp lên</Text><Text style={[styles.detail, { color: theme.textSecondary }]}>PDF, DOCX, PNG, JPG · Tối đa 5 tệp, 10 MB/tệp</Text>
        </Pressable>
      </LeaveCard>
    </> : !loading ? <LeaveButton title="Thử lại" secondary onPress={() => { void load(); }} /> : null}
    <ProfileFeedback message={error === previewError ? '' : error} error /><ProfileFeedback message={notice} />
  </LeavePage>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, draftAction: { flex: 0.44 }, iconButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  label: { fontSize: 12, fontWeight: '600', lineHeight: 18 }, detail: { fontSize: 10, lineHeight: 15 },
  segment: { flexDirection: 'row', padding: 3, borderRadius: 8, gap: 3 }, segmentItem: { flex: 1, minHeight: 49, borderWidth: 1, borderRadius: 6, alignItems: 'center', justifyContent: 'center', padding: 4 }, segmentLabel: { fontSize: 12, fontWeight: '600' },
  dates: { flexDirection: 'row', gap: 8 }, totalBand: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 10, borderRadius: 6, flexWrap: 'wrap' },
  reason: { minHeight: 105, borderWidth: 1, borderRadius: 7, padding: 10, fontSize: 13, textAlignVertical: 'top' },
  upload: { alignItems: 'center', justifyContent: 'center', gap: 6, padding: 16, borderWidth: 1, borderStyle: 'dashed', borderRadius: 8, minHeight: 120 }, uploadText: { fontSize: 12, fontWeight: '500' },
  uploadIcon: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
});
