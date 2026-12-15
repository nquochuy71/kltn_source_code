import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { LeaveButton, LeaveCard, LeavePage } from '@/components/leave-ui';
import { ProfileFeedback, ProfileField } from '@/components/profile-ui';
import { LeaveRequestSummary } from '@/components/leave-request-summary';
import { BrandColors } from '@/constants/theme';
import { leaveService } from '@/services/leave.service';
import { leaveData, leaveError } from '@/utils/leave';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { LeaveChangeAction, LeaveRequestDetail } from '@/utils/types';

type Action = 'APPROVED' | 'REJECTED' | LeaveChangeAction;
type ReasonAction = Exclude<Action, 'APPROVED' | 'APPROVE_CANCEL'>;
const reasonLabels: Record<ReasonAction, string> = {
  REJECTED: 'Lý do từ chối', REJECT_CANCEL: 'Lý do từ chối hủy', WITHDRAW: 'Lý do rút đơn', REQUEST_CANCEL: 'Lý do yêu cầu hủy',
};
const confirmationLabels: Record<ReasonAction, string> = {
  REJECTED: 'Xác nhận từ chối', REJECT_CANCEL: 'Xác nhận từ chối hủy', WITHDRAW: 'Xác nhận rút đơn', REQUEST_CANCEL: 'Gửi yêu cầu hủy',
};
function canPerform(detail: LeaveRequestDetail, action: Action) {
  if (action === 'WITHDRAW') return detail.canWithdraw && detail.request.status === 'PENDING';
  if (action === 'REQUEST_CANCEL') return detail.canRequestCancellation && detail.request.status === 'APPROVED';
  if (action === 'APPROVED' || action === 'REJECTED') return detail.canApprove && detail.request.status === 'PENDING';
  return detail.canReviewCancellation && detail.request.status === 'CANCEL_REQUESTED';
}
export default function LeaveRequestDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <LeaveRequestDetailContent key={id} id={id} />;
}

function LeaveRequestDetailContent({ id }: { id: string }) {
  const [detail, setDetail] = useState<LeaveRequestDetail | null>(null), [loading, setLoading] = useState(true);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false), [formAction, setFormAction] = useState<ReasonAction | null>(null), [reason, setReason] = useState('');
  const focused = useRef(false), loadId = useRef(0), mutation = useRef(false), focusEpoch = useRef(0);
  const reload = useCallback(async () => {
    const ticket = ++loadId.current, version = getAuthSessionVersion();
    setLoading(true); setError('');
    try {
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,191}$/.test(id)) throw new Error('Mã đơn không hợp lệ.');
      const data = leaveData(await leaveService.getRequest(id));
      if (focused.current && ticket === loadId.current && version === getAuthSessionVersion()) setDetail(data);
    } catch (cause) {
      if (focused.current && ticket === loadId.current && version === getAuthSessionVersion()) { setDetail(null); setError(leaveError(cause)); }
    } finally { if (focused.current && ticket === loadId.current) setLoading(false); }
  }, [id]);
  useFocusEffect(useCallback(() => {
    focused.current = true; focusEpoch.current++; setDetail(null); setNotice(''); setActionError(''); setFormAction(null); setReason(''); void reload();
    return () => { focused.current = false; focusEpoch.current++; loadId.current++; };
  }, [reload]));
  const perform = async (action: Action) => {
    if (!detail || mutation.current || loading) return;
    if (!canPerform(detail, action)) return;
    if (action !== 'APPROVED' && action !== 'APPROVE_CANCEL' && reason.trim().length < 3) { setActionError('Nhập lý do có ít nhất 3 ký tự.'); return; }
    mutation.current = true; setBusy(true); setActionError(''); setNotice(''); const version = getAuthSessionVersion(), epoch = focusEpoch.current;
    const current = () => focused.current && version === getAuthSessionVersion() && epoch === focusEpoch.current;
    try {
      const result = action === 'APPROVED' || action === 'REJECTED'
        ? await leaveService.decide(detail.request.id, action, reason.trim() || undefined, detail.updatedAt)
        : await leaveService.change(detail.request.id, action, action === 'APPROVE_CANCEL' ? undefined : reason.trim());
      leaveData(result);
      if (!current()) return;
      setNotice(result.message || 'Đã xử lý đơn.'); setFormAction(null); setReason('');
      await reload();
    } catch (cause) {
      if (!current()) return;
      setActionError(leaveError(cause)); await reload();
    } finally { mutation.current = false; if (version === getAuthSessionVersion()) setBusy(false); }
  };
  const selectedAction = detail && formAction && canPerform(detail, formAction) ? formAction : null;
  const openAction = (action: ReasonAction) => { setFormAction(action); setReason(''); setActionError(''); setNotice(''); };
  const approval = Boolean(detail && canPerform(detail, 'APPROVED'));
  const reviewCancellation = Boolean(detail && canPerform(detail, 'APPROVE_CANCEL'));
  const footer = detail ? selectedAction ? <>
    <View style={styles.footerButton}><LeaveButton title="Hủy" secondary disabled={busy} onPress={() => { setFormAction(null); setReason(''); setActionError(''); }} /></View>
    <View style={styles.footerButton}><LeaveButton title={confirmationLabels[selectedAction]} danger={selectedAction !== 'REQUEST_CANCEL'} filled busy={busy}
      disabled={loading || reason.trim().length < 3} onPress={() => { void perform(selectedAction); }} /></View>
  </> : approval || reviewCancellation ? <>
    <View style={styles.footerButton}><LeaveButton title={approval ? 'Từ chối' : 'Từ chối hủy'} icon="close-outline" danger filled disabled={busy || loading}
      onPress={() => openAction(approval ? 'REJECTED' : 'REJECT_CANCEL')} /></View>
    <View style={styles.footerButton}><LeaveButton title={approval ? 'Duyệt' : 'Chấp thuận hủy'} icon="checkmark-outline" busy={busy} disabled={loading} onPress={() => {
      if (approval) void perform('APPROVED');
      else Alert.alert('Chấp thuận hủy đơn?', 'Đơn sẽ bị hủy và công, số dư phép được đối chiếu lại.',
        [{ text: 'Để sau', style: 'cancel' }, { text: 'Chấp thuận hủy', onPress: () => { void perform('APPROVE_CANCEL'); } }]);
    }} /></View>
  </> : canPerform(detail, 'WITHDRAW') ? <View style={styles.footerButton}><LeaveButton title="Rút đơn" danger filled disabled={busy || loading} onPress={() => openAction('WITHDRAW')} /></View>
    : canPerform(detail, 'REQUEST_CANCEL') ? <View style={styles.footerButton}><LeaveButton title="Yêu cầu hủy" secondary disabled={busy || loading} onPress={() => openAction('REQUEST_CANCEL')} /></View> : null : null;
  return <LeavePage title="Chi tiết đơn nghỉ phép" footer={footer} refreshing={loading && Boolean(detail)} onRefresh={() => { if (!mutation.current) void reload(); }}>
    {error ? <><ProfileFeedback message={error} error /><LeaveButton title="Thử lại" secondary onPress={() => { void reload(); }} /></> : null}
    {!detail && loading ? <ActivityIndicator color={BrandColors.primary} /> : null}
    {detail ? <>
      <LeaveRequestSummary request={detail.request} disabled={busy || loading} />
      {selectedAction ? <LeaveCard>
        <ProfileField label={reasonLabels[selectedAction]} value={reason} onChangeText={setReason} multiline maxLength={1000}
          placeholder="Nhập lý do (ít nhất 3 ký tự)" editable={!busy && !loading} autoFocus />
      </LeaveCard> : null}
    </> : null}
    <ProfileFeedback message={notice} /><ProfileFeedback message={actionError} error />
  </LeavePage>;
}
const styles = StyleSheet.create({ footerButton: { flex: 1, minWidth: 0 } });
