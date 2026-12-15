import { useCallback, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { isAxiosError } from 'axios';
import { ProfilePage, ProfileLoadState, ProfileFeedback } from '@/components/profile-ui';
import { LeadButton, LeadCard, LeadInput } from '@/components/lead-ui';
import { LiveTimer } from '@/components/LiveTimer';
import { SummaryTiles } from '@/components/SummaryTiles';
import { workTitle } from '@/utils/work-title';
import { TaskDossierPanels } from '@/components/TaskDossierPanels';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { taskService } from '@/services/task.service';
import { profileErrorMessage } from '@/utils/profile';
import type { ApiResponse, TaskDetail, TaskItem } from '@/utils/types';

const taskLabels: Record<TaskItem['status'], string> = {
  TODO: 'Cần làm', IN_PROGRESS: 'Đang làm', WAITING_DOCS: 'Chờ hồ sơ', REVIEW: 'Chờ duyệt',
  STUCK: 'Vướng mắc', DONE: 'Hoàn thành', SUBMITTED: 'Đã duyệt', DELIVERED: 'Đã bàn giao', CANCELLED: 'Đã hủy',
};

export default function TaskDetailScreen() {
  const { id, qc } = useLocalSearchParams<{ id: string; qc?: string }>();
  return <TaskDetailContent key={id} id={id} openQc={qc === '1'} />;
}

function TaskDetailContent({ id, openQc }: { id: string; openQc: boolean }) {
  const theme = useTheme();
  const [loaded, setLoaded] = useState<{ task: TaskDetail; at: number }>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [prompt, setPrompt] = useState<'wait' | 'stuck'>();
  const request = useRef(0);
  const command = useRef(false);
  const load = useCallback(async () => {
    const revision = ++request.current;
    try {
      const result = await taskService.getTaskDetail(id);
      if (!result.success || !result.data) throw new Error(result.error?.message ?? 'Không tìm thấy công việc.');
      if (request.current === revision) { setLoaded({ task: result.data, at: Date.now() }); setError(''); }
    } catch (cause) {
      if (request.current !== revision) return;
      if (isAxiosError(cause) && [401, 403, 404].includes(cause.response?.status ?? 0)) setLoaded(undefined);
      setError(profileErrorMessage(cause, 'Không thể tải công việc. Trạng thái hiển thị chưa được xác minh.'));
    } finally { if (request.current === revision) setLoading(false); }
  }, [id]);
  useFocusEffect(useCallback(() => {
    void load();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
    return () => { request.current += 1; subscription.remove(); };
  }, [load]));
  const task = loaded?.task;
  const perform = async (operation: () => Promise<ApiResponse>, rollback?: () => void) => {
    if (command.current) return;
    command.current = true;
    setBusy(true);
    try {
      const result = await operation();
      if (!result.success) throw new Error(result.error?.message ?? 'Không thể cập nhật công việc.');
      setPrompt(undefined);
      setNote('');
      await load();
    } catch (cause) {
      rollback?.();
      await load();
      setError(profileErrorMessage(cause, 'Chưa xác minh được kết quả thao tác. Vui lòng tải lại.'));
    } finally { command.current = false; setBusy(false); }
  };
  const toggle = (itemId: string, done: boolean) => {
    if (!loaded || command.current) return;
    const update = (value: boolean) => setLoaded(current => current && ({
      ...current, task: { ...current.task, checklist: current.task.checklist.map(item => item.id === itemId ? { ...item, done: value } : item) },
    }));
    update(done);
    void perform(() => taskService.toggleChecklist(id, itemId, done), () => update(!done));
  };
  return <ProfilePage title={task?.isParentJob ? 'Chi tiết kỳ công việc' : task?.parentTaskId ? 'Chi tiết đầu việc' : 'Chi tiết công việc'}
    icon={task?.isParentJob ? 'layers-outline' : 'clipboard-outline'} back compactHeader onRefresh={() => void load()} refreshing={loading && !!loaded}>
    {!task ? <ProfileLoadState loading={loading} error={error} retry={() => { setLoading(true); void load(); }} /> : <>
      <ProfileFeedback message={error} error />
      <LeadCard accent>
        <View style={styles.badges}>
          {task.period && <Text style={[styles.badge, { color: theme.textSecondary, backgroundColor: theme.backgroundElement }]}>Kỳ {task.period}</Text>}
          <Text style={[styles.badge, {
            color: task.status === 'STUCK' ? theme.error : task.status === 'WAITING_DOCS' ? theme.warning : theme.text,
            backgroundColor: task.status === 'STUCK' ? theme.dangerSurface : task.status === 'WAITING_DOCS' ? theme.warningSurface : theme.brandSurface,
          }]}>{task.status === 'DONE' && task.requiresReview ? 'Chờ nộp QC' : taskLabels[task.status]}</Text>
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{task.isParentJob ? workTitle(task.title, task.period) : task.title}</Text>
        {task.customer && <LeadButton icon="business-outline" label={[task.customer.fileCode, task.customer.name].filter(Boolean).join(' · ')}
          onPress={() => router.push({ pathname: '/lookup/customers/[id]', params: { id: task.customer!.id } })} />}
        {!!task.dueAt && <Text style={{ color: theme.textSecondary }}>Hạn {new Date(task.dueAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</Text>}
        {task.note && <Text style={{ color: theme.text }}>{task.note}</Text>}
        {task.isLocked && <Text style={{ color: theme.warning }}>Công việc đang bị khóa.</Text>}
        {task.revertReason && <Text style={{ color: theme.warning }}>Yêu cầu làm lại · {task.revertReason}</Text>}
        {task.stuckNote && <Text style={{ color: theme.error }}>{task.stuckNote}</Text>}
        {task.waitNote && <Text style={{ color: theme.textSecondary }}>{task.waitNote}</Text>}
      </LeadCard>
      {task.isParentJob ? <LeadCard title="Tiến độ và đầu việc" icon="list-outline">
        {!!task.steps?.length ? <>
          <Text style={{ color: theme.text }}>{task.steps.filter(step => step.complete).length}/{task.steps.length} bước hoàn thành · {Math.round(task.steps.filter(step => step.complete).length / task.steps.length * 100)}%</Text>
          <SummaryTiles items={[
            { label: 'Đang làm', value: String(task.steps.filter(step => step.status === 'IN_PROGRESS').length) },
            { label: 'Chờ duyệt', value: String(task.steps.filter(step => step.status === 'REVIEW').length) },
            { label: 'Vướng mắc', value: String(task.steps.filter(step => step.status === 'STUCK').length) },
          ]} />
          <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: task.steps.length, now: task.steps.filter(step => step.complete).length }}
            style={{ height: 6, borderRadius: 4, backgroundColor: theme.backgroundElement }}>
            <View style={{ height: 6, borderRadius: 4, backgroundColor: BrandColors.primary, width: `${task.steps.filter(step => step.complete).length / task.steps.length * 100}%` }} />
          </View>
          {task.steps.map(step => {
            const status = step.status === 'DONE' && step.requiresReview ? 'Chờ nộp QC' : taskLabels[step.status];
            return <Pressable key={step.id} accessibilityRole="button" accessibilityHint="Mở chi tiết đầu việc"
              style={({ pressed }) => [styles.step, { borderColor: theme.attendanceBorder,
                backgroundColor: pressed ? theme.pressedCardSurface : theme.attendanceSurface }]}
              onPress={() => router.push({ pathname: '/tasks/[id]', params: { id: step.id } })}>
              <View style={[styles.stepIcon, { backgroundColor: step.complete ? theme.successSurface : theme.brandSurface }]}>
                <Ionicons name={step.isLocked ? 'lock-closed-outline' : step.complete ? 'checkmark' : 'list-outline'}
                  size={18} color={step.complete ? theme.success : theme.textSecondary} />
              </View>
              <View style={styles.stepCopy}>
                <Text style={[styles.stepName, { color: theme.text }]}>{step.title}</Text>
                <Text style={{ color: step.status === 'STUCK' ? theme.error : theme.textSecondary }}>
                  {status}{step.requiresReview ? ' · QC' : ''}{step.executorName ? ` · ${step.executorName}` : ''}
                </Text>
                {step.blockedByGate && <Text style={{ color: theme.warning }}>Chờ {step.blockedByGate}</Text>}
                {step.isLocked && !step.blockedByGate && <Text style={{ color: theme.warning }}>Đang khóa</Text>}
              </View>
              <Ionicons name="chevron-forward" size={17} color={theme.textSecondary} />
            </Pressable>;
          })}
        </> : <Text style={{ color: theme.warning }}>Kỳ chưa có bước tác nghiệp. Kiểm tra cấu hình trên Web.</Text>}
      </LeadCard> : <LeadCard title="Tác nghiệp" icon="timer-outline">
        <LiveTimer task={task} receivedAt={loaded.at} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {task.canStart && <LeadButton label="Bắt đầu" icon="play-outline" primary disabled={busy} onPress={() => void perform(() => taskService.updateStatus(id, 'IN_PROGRESS'))} />}
          {task.canComplete && <LeadButton label={task.requiresReview ? 'Hoàn tất phần làm' : 'Hoàn thành'} icon="checkmark" primary disabled={busy} onPress={() => void perform(() => taskService.updateStatus(id, 'DONE'))} />}
          {task.canPause && <LeadButton label="Tạm dừng" disabled={busy} onPress={() => void perform(() => taskService.taskAction(id, 'pause'))} />}
          {task.canResume && <LeadButton label="Tiếp tục" disabled={busy} onPress={() => void perform(() => taskService.taskAction(id, 'resume'))} />}
          {task.canReceiveDocs && <LeadButton label="Đã nhận hồ sơ" disabled={busy} onPress={() => void perform(() => taskService.taskAction(id, 'docs_received'))} />}
          {task.canWaitForDocs && <LeadButton label="Chờ hồ sơ" disabled={busy} onPress={() => setPrompt('wait')} />}
          {task.canReportStuck && <LeadButton label="Báo vướng" disabled={busy} onPress={() => setPrompt('stuck')} />}
        </View>
        {prompt && <>
          <LeadInput label={prompt === 'wait' ? 'Hồ sơ cần bổ sung' : 'Nội dung vướng mắc'} value={note} onChangeText={setNote} multiline maxLength={2000} />
          <LeadButton label="Xác nhận" primary disabled={busy || !note.trim()} onPress={() => void perform(() => prompt === 'wait'
            ? taskService.taskAction(id, 'wait_for_docs', note.trim()) : taskService.reportStuck(id, note.trim()))} />
          <LeadButton label="Hủy" disabled={busy} onPress={() => setPrompt(undefined)} />
        </>}
      </LeadCard>}
      {!!task.checklist.length && <LeadCard title={`Checklist · ${task.checklist.filter(item => item.done).length}/${task.checklist.length}`} icon="checkbox-outline">
        {task.checklist.map(item => <LeadButton key={item.id} icon={item.done ? 'checkbox-outline' : 'square-outline'} label={item.title}
          disabled={busy || !task.canEditChecklist} onPress={() => toggle(item.id, !item.done)} />)}
      </LeadCard>}
      <LeadCard title="Nhân sự" icon="people-outline">
        {([['Quản lý', task.managerName], ['Phụ trách', task.assigneeName], ['Thực hiện', task.executorName]] as const)
          .filter(([label, name]) => !task.isParentJob || label !== 'Thực hiện' || name)
          .map(([label, name]) => <View key={label} style={[styles.person, { borderTopColor: theme.attendanceBorder }]}>
            <Text style={{ color: theme.textSecondary }}>{label}</Text>
            <Text style={[styles.personName, { color: name ? theme.text : theme.textSecondary }]}>{name || 'Chưa phân công'}</Text>
          </View>)}
      </LeadCard>
      <TaskDossierPanels task={task} openQc={openQc} onChanged={load} />
    </>}
  </ProfilePage>;
}

const styles = StyleSheet.create({
  title: { fontSize: 19, lineHeight: 26, fontWeight: '700' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  badge: { overflow: 'hidden', borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  person: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, borderTopWidth: 1, paddingTop: 8 },
  personName: { flexShrink: 1, textAlign: 'right', fontWeight: '600' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, borderWidth: 1, borderRadius: 12 },
  stepIcon: { width: 32, height: 32, borderRadius: 9, alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center' },
  stepCopy: { flex: 1, minWidth: 0, gap: 3 },
  stepName: { fontSize: 14, lineHeight: 19, fontWeight: '700' },
});
