import { Text } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { CONTRACT_STATUS_LABELS } from '@/utils/lookup';
import type { LookupContract } from '@/utils/types';

export function ContractStatusBadge({ contract }: { contract: LookupContract }) {
  const theme = useTheme();
  const status = contract.status ?? '';
  const late = status === 'EXPIRED' || (status === 'ACTIVE' && (contract.daysRemaining ?? 0) < 0);
  const soon = contract.isExpiringSoon;
  const active = status === 'ACTIVE';
  const label = late ? 'Hết hạn' : soon ? contract.daysRemaining === 0 ? 'Hết hạn hôm nay' : `Sắp hết hạn · Còn ${contract.daysRemaining} ngày`
    : CONTRACT_STATUS_LABELS[status] ?? (status || 'Chưa có trạng thái');
  return <Text style={{
    alignSelf: 'flex-start', overflow: 'hidden', borderRadius: 16, paddingHorizontal: 9, paddingVertical: 4, fontSize: 12, fontWeight: '700',
    color: late ? theme.error : soon ? theme.warning : active ? theme.success : theme.textSecondary,
    backgroundColor: late ? theme.dangerSurface : soon ? theme.warningSurface : active ? theme.successSurface : theme.backgroundElement,
  }}>{label}</Text>;
}
