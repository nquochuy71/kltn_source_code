import { Text } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { CUSTOMER_STATUS_LABELS } from '@/utils/lookup';

const serviceLabels: Record<string, string> = { PENDING: 'Chờ kích hoạt', ACTIVE: 'Đang hoạt động', PAUSED: 'Tạm dừng', ENDED: 'Đã kết thúc' };

export function CustomerStatusBadge({ status, service }: { status: string; service?: boolean }) {
  const theme = useTheme();
  const active = status === 'ACTIVE';
  const waiting = ['LEAD', 'REVIEWING', 'PAUSED', 'PENDING'].includes(status);
  return <Text style={{
    alignSelf: 'flex-start', borderRadius: 16, paddingVertical: 4, paddingHorizontal: 9, fontSize: 12, fontWeight: '700',
    color: active ? theme.success : waiting ? theme.warning : theme.textSecondary,
    backgroundColor: active ? theme.successSurface : waiting ? theme.warningSurface : theme.backgroundElement,
  }}>{(service ? serviceLabels : CUSTOMER_STATUS_LABELS)[status] ?? status}</Text>;
}
