import type { LeaveRequestItem, LeaveStatus } from './types';

export type LeaveTone = 'success' | 'warning' | 'danger' | 'neutral';
export const leaveStatusPresentation: Record<LeaveStatus, { label: string; tone: LeaveTone }> = {
  PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' }, WITHDRAWN: { label: 'Đã rút', tone: 'neutral' },
  CANCEL_REQUESTED: { label: 'Chờ hủy', tone: 'warning' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};
export interface LeaveStage {
  key: string; label: string; state: 'done' | 'current' | 'upcoming'; tone: LeaveTone;
  at?: string | null; actor?: string | null;
}

// A withdrawn request never passes through the approved stage.
export function leaveRequestStages(request: LeaveRequestItem): LeaveStage[] {
  const stages: LeaveStage[] = [{ key: 'submitted', label: 'Đã nộp', state: 'done', tone: 'success', at: request.createdAt, actor: request.userName }];
  if (request.firstApprovedAt) stages.push({ key: 'first', label: 'Duyệt bước 1', state: 'done', tone: 'success', at: request.firstApprovedAt, actor: request.firstApprovedByName });
  if (request.status === 'WITHDRAWN') stages.push({ key: 'withdrawn', label: 'Đã rút', state: 'current', tone: 'neutral', at: request.cancelledAt, actor: request.userName });
  else if (request.status === 'REJECTED') stages.push({ key: 'rejected', label: 'Từ chối', state: 'current', tone: 'danger', at: request.approvedAt, actor: request.approverName });
  else if (request.status === 'PENDING') {
    stages.push({ key: 'pending', label: request.firstApprovedAt ? 'Chờ duyệt bước 2' : 'Chờ duyệt', state: 'current', tone: 'warning' });
    stages.push({ key: 'approved', label: 'Đã duyệt', state: 'upcoming', tone: 'neutral' });
  } else {
    stages.push({ key: 'approved', label: 'Đã duyệt', state: request.status === 'APPROVED' ? 'current' : 'done', tone: 'success', at: request.approvedAt, actor: request.approverName });
    if (request.status === 'CANCEL_REQUESTED') stages.push({ key: 'cancel-pending', label: 'Chờ hủy', state: 'current', tone: 'warning' });
    if (request.status === 'CANCELLED') stages.push({ key: 'cancelled', label: 'Đã hủy', state: 'current', tone: 'neutral', at: request.cancelledAt });
  }
  return stages;
}
