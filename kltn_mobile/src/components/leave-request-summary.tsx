import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LeaveAttachment } from '@/components/leave-attachment';
import { leavePeriodLabel } from '@/components/leave-ui';
import { BrandColors, ScreenLayout } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { displayProfileDate } from '@/utils/profile';
import { notificationTimestamp } from '@/utils/notifications';
import { leaveRequestStages, leaveStatusPresentation, type LeaveTone } from '@/utils/leave-request-detail';
import type { LeaveRequestItem } from '@/utils/types';

export function LeaveRequestSummary({ request, disabled = false, compact = false }: { request: LeaveRequestItem; disabled?: boolean; compact?: boolean }) {
  const theme = useTheme();
  const status = leaveStatusPresentation[request.status];
  const colors = (tone: LeaveTone) => tone === 'success' ? { color: BrandColors.primary, surface: theme.brandSurface } :
    tone === 'warning' ? { color: theme.warning, surface: theme.warningSurface } :
    tone === 'danger' ? { color: theme.error, surface: theme.dangerSurface } : { color: theme.textSecondary, surface: theme.backgroundElement };
  const statusColors = colors(status.tone);
  const period = `${request.leaveTypeLabel} · ${request.totalDays.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ngày · ${leavePeriodLabel(request.period)}`;
  const dates = `${displayProfileDate(request.startDate)} – ${displayProfileDate(request.endDate)}`;
  const reviewer = [request.assignedApproverName, request.escalatedApproverName].filter(Boolean).join(' hoặc ');
  const waiting = request.status === 'PENDING' || request.status === 'CANCEL_REQUESTED';
  const stages = leaveRequestStages(request);
  const currentStage = stages.find(stage => stage.state === 'current');
  const overdue = request.status === 'PENDING' && Boolean(request.escalatedAt);
  const pill = <View style={[styles.pill, { backgroundColor: statusColors.surface }]}><Text style={[styles.pillText, { color: statusColors.color }]}>{status.label}</Text></View>;
  if (compact) return <View style={styles.compact}>
    <View style={styles.compactHeading}><Text style={[styles.person, styles.grow, { color: theme.text }]}>{request.departmentName || 'Chưa có phòng ban'}</Text>{pill}</View>
    <Text style={[styles.body, { color: theme.textSecondary }]}>{period}</Text>
    <Text style={[styles.body, { color: theme.text }]}>{dates}</Text>
    {request.attachments.length > 0 ? <Text style={[styles.small, { color: theme.textSecondary }]}>{request.attachments.length} tài liệu đính kèm</Text> : null}
  </View>;

  return <View style={styles.stack}>
    <View style={[styles.card, { backgroundColor: theme.background, borderColor: theme.attendanceBorder, borderTopColor: overdue ? theme.warning : BrandColors.primary }]}>
      <View style={styles.meta}>
        <View style={[styles.pill, { backgroundColor: overdue ? theme.dangerSurface : theme.brandSurface }]}><Text style={[styles.pillText, { color: overdue ? theme.error : BrandColors.primary }]}>{overdue ? 'Quá hạn duyệt' : 'Đơn nghỉ phép'}</Text></View>
        <Text style={[styles.small, styles.timestamp, { color: theme.textSecondary }]}>Nộp {notificationTimestamp(request.createdAt)}</Text>
      </View>
      <Text accessibilityRole="header" style={[styles.headline, { color: theme.text }]}>Đơn nghỉ phép của {request.userName}</Text>
      <View style={[styles.identity, { backgroundColor: theme.attendanceSurface }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Xem hồ sơ ${request.userName}`} disabled={disabled}
          onPress={() => router.push({ pathname: '/employees/[id]', params: { id: request.userId } })}
          style={({ pressed }) => [styles.employee, { opacity: pressed ? 0.7 : 1 }]}>
          <View style={[styles.avatar, { backgroundColor: BrandColors.primary }]}><Text style={styles.initials}>{request.userName.trim().split(/\s+/).slice(-2).map(part => part[0]).join('')}</Text></View>
          <View style={styles.grow}><View style={styles.nameRow}>
            <Text style={[styles.person, { color: theme.text }]}>{request.userName}</Text>
            {request.userCode ? <Text style={[styles.code, { color: theme.taskCategoryText, backgroundColor: theme.taskCategorySurface }]}>{request.userCode}</Text> : null}
          </View><Text style={[styles.small, { color: theme.textSecondary }]}>{request.departmentName}</Text></View>
        </Pressable>
        <View style={styles.status}><Text style={[styles.statusLabel, { color: theme.textSecondary }]}>TRẠNG THÁI</Text>{pill}</View>
      </View>
      <View style={[styles.infoRow, { borderBottomColor: theme.attendanceBorder }]}><Ionicons name="time-outline" size={16} color={theme.textSecondary} /><Text style={[styles.infoLabel, { color: theme.textSecondary }]}>Hình thức nghỉ</Text><Text style={[styles.infoValue, { color: theme.text }]}>{period}</Text></View>
      <View style={[styles.infoRow, { borderBottomColor: theme.attendanceBorder }]}><Ionicons name="calendar-outline" size={16} color={theme.textSecondary} /><Text style={[styles.infoLabel, { color: theme.textSecondary }]}>Thời gian</Text><Text style={[styles.infoValue, { color: theme.text }]}>{dates}</Text></View>
      <View style={[styles.reason, { borderLeftColor: BrandColors.primary, backgroundColor: theme.attendanceSurface }]}><Text style={[styles.small, { color: theme.textSecondary }]}>Lý do xin nghỉ</Text><Text selectable style={[styles.body, { color: theme.text }]}>{request.reason}</Text></View>
      {request.rejectReason ? <View style={[styles.reason, { borderLeftColor: theme.error, backgroundColor: theme.dangerSurface }]}><Text style={[styles.small, { color: theme.error }]}>Lý do từ chối</Text><Text selectable style={[styles.body, { color: theme.text }]}>{request.rejectReason}</Text></View> : null}
      {request.cancellationReason ? <View style={[styles.reason, { borderLeftColor: theme.border, backgroundColor: theme.attendanceSurface }]}><Text style={[styles.small, { color: theme.textSecondary }]}>{request.status === 'WITHDRAWN' ? 'Lý do rút đơn' : request.status === 'CANCELLED' ? 'Lý do hủy đơn' : 'Lý do yêu cầu hủy'}</Text><Text selectable style={[styles.body, { color: theme.text }]}>{request.cancellationReason}</Text></View> : null}
      {request.cancellationRejectReason ? <View style={[styles.reason, { borderLeftColor: theme.error, backgroundColor: theme.dangerSurface }]}><Text style={[styles.small, { color: theme.error }]}>Lý do từ chối hủy</Text><Text selectable style={[styles.body, { color: theme.text }]}>{request.cancellationRejectReason}</Text></View> : null}
      {request.attachments.length > 0 ? <View style={styles.attachments}><Text style={[styles.sectionTitle, { color: theme.text }]}>Tài liệu đính kèm ({request.attachments.length})</Text>{request.attachments.map(file => <LeaveAttachment key={file.id} file={file} disabled={disabled} />)}</View> : null}
    </View>
    <View style={[styles.timelineCard, { borderColor: theme.attendanceBorder, backgroundColor: theme.background }]}>
      <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>Quy trình phê duyệt</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stages}>
        {stages.map((stage, index) => {
          const current = stage.state === 'current', upcoming = stage.state === 'upcoming';
          const stageColors = colors(current && stage.tone === 'neutral' ? 'success' : stage.tone);
          return <View key={stage.key} style={styles.stage} accessibilityLabel={`${stage.label}${stage.at ? `, ${notificationTimestamp(stage.at)}` : ''}${stage.actor ? `, ${stage.actor}` : ''}`}>
            {index < stages.length - 1 ? <View style={[styles.connector, { backgroundColor: stage.state === 'done' ? BrandColors.primary : theme.border }]} /> : null}
            <View accessibilityState={{ selected: current }} style={[styles.stageDot, { borderColor: upcoming ? theme.border : stageColors.color, backgroundColor: current ? stageColors.color : upcoming ? theme.background : stageColors.surface }]}>{stage.state === 'done' ? <Ionicons name="checkmark" size={13} color={stageColors.color} /> : <Text style={[styles.stageNumber, { color: current ? BrandColors.onPrimary : upcoming ? theme.textSecondary : stageColors.color }]}>{index + 1}</Text>}</View>
            <Text style={[styles.stageLabel, { color: upcoming ? theme.textSecondary : stageColors.color, fontWeight: current ? '700' : '500' }]}>{stage.label}</Text>
          </View>;
        })}
      </ScrollView>
      {waiting ? <Text style={[styles.body, { color: theme.textSecondary }]}>{request.status === 'CANCEL_REQUESTED' ? 'Chờ duyệt hủy' : 'Đang chờ'}: {reviewer || 'Người có quyền phê duyệt'}</Text> : null}
      {!waiting && currentStage ? <Text style={[styles.small, { color: theme.textSecondary }]}>{currentStage.label}{currentStage.actor ? ` bởi ${currentStage.actor}` : ''}{currentStage.at ? ` · ${notificationTimestamp(currentStage.at)}` : ''}</Text> : null}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  stack: { gap: 12 }, grow: { flex: 1, minWidth: 0 }, compact: { gap: 5 }, compactHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  card: { borderWidth: 1, borderTopWidth: 3, borderRadius: 14, padding: ScreenLayout.cardPadding, gap: 12 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, timestamp: { flex: 1, textAlign: 'right' },
  headline: { fontSize: 16, lineHeight: 23, fontWeight: '700' }, person: { fontSize: 13, lineHeight: 19, fontWeight: '700', flexShrink: 1 },
  identity: { padding: 10, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }, employee: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }, initials: { color: BrandColors.onPrimary, fontSize: 13, fontWeight: '700' },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 }, code: { fontSize: 10, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 3 },
  status: { alignItems: 'flex-end', gap: 4, maxWidth: '33%' }, statusLabel: { fontSize: 8, letterSpacing: 0.4 },
  pill: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4, alignSelf: 'flex-start' }, pillText: { fontSize: 10, lineHeight: 14, fontWeight: '600' },
  infoRow: { flexDirection: 'row', gap: 7, alignItems: 'flex-start', paddingBottom: 10, borderBottomWidth: 1 }, infoLabel: { width: 74, fontSize: 11, lineHeight: 18 }, infoValue: { flex: 1, fontSize: 12, lineHeight: 18, textAlign: 'right', fontWeight: '500' },
  reason: { padding: 10, borderLeftWidth: 3, borderRadius: 5, gap: 5 }, body: { fontSize: 13, lineHeight: 20 }, small: { fontSize: 10, lineHeight: 16 },
  attachments: { gap: 8 }, sectionTitle: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
  timelineCard: { borderWidth: 1, borderRadius: 12, padding: ScreenLayout.cardPadding, gap: 12 }, stages: { flexGrow: 1, paddingVertical: 2 },
  stage: { flex: 1, minWidth: 92, alignItems: 'center', gap: 5, paddingHorizontal: 4 }, connector: { position: 'absolute', top: 10, left: '50%', width: '100%', height: 2 },
  stageDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' }, stageNumber: { fontSize: 10, fontWeight: '700' },
  stageLabel: { fontSize: 11, lineHeight: 16, textAlign: 'center' },
});
