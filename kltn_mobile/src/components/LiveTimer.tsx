import { useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { BrandColors } from '@/constants/theme';
import type { TaskDetail } from '@/utils/types';

type TimerTask = Pick<TaskDetail, 'startedAt' | 'status' | 'serverNow' | 'pausedSeconds' | 'waitStartedAt' |
  'pausedAt' | 'actualHours' | 'autoPaused' | 'benchmarkHours' | 'hoursCapped'>;

export function LiveTimer({ task, receivedAt, compact = false }: { task: TimerTask; receivedAt: number; compact?: boolean }) {
  const theme = useTheme();
  const [now, setNow] = useState(Date.now);
  const running = !!task.startedAt && ['IN_PROGRESS', 'WAITING_DOCS'].includes(task.status);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') setNow(Date.now()); }, 1000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') setNow(Date.now()); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [running]);
  const clock = (task.serverNow ? Date.parse(task.serverNow) : receivedAt) + Math.max(0, now - receivedAt);
  const elapsedSince = (date?: string | null) => date ? Math.max(0, Math.floor((clock - Date.parse(date)) / 1000)) : 0;
  const seconds = running ? Math.max(0, elapsedSince(task.startedAt) - (task.pausedSeconds ?? 0) - elapsedSince(task.waitStartedAt) - elapsedSince(task.pausedAt))
    : Math.round((task.actualHours ?? 0) * 3600);
  const display = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  if (compact) return <Text style={{ color: theme.textSecondary, fontVariant: ['tabular-nums'] }}>
    {task.pausedAt ? 'Tạm dừng' : task.waitStartedAt ? 'Chờ hồ sơ' : 'Đang làm'} · {display}
  </Text>;
  return <View style={{ padding: 12, gap: 5, borderRadius: 12, backgroundColor: theme.brandSurface }}>
    <Text style={{ color: theme.textSecondary }}>{task.autoPaused ? 'Tạm dừng tự động' : task.pausedAt ? 'Đang tạm dừng' : task.waitStartedAt ? 'Đang chờ hồ sơ' : running ? 'Thời gian tác nghiệp' : 'Giờ đã ghi nhận'}</Text>
    <Text style={{ color: BrandColors.primary, fontSize: 25, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{display}</Text>
    {task.benchmarkHours != null && <Text style={{ color: theme.textSecondary }}>Định mức {task.benchmarkHours} giờ</Text>}
    {task.hoursCapped && <Text style={{ color: theme.warning }}>Đã áp trần giờ</Text>}
  </View>;
}
