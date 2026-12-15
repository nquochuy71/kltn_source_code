import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { isAxiosError } from 'axios';
import { leaveService } from '@/services/leave.service';
import { leaveData, leaveError } from '@/utils/leave';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { LeaveApprovalList, LeaveFilter, MyLeaveList } from '@/utils/types';

export function useLeaveRequests(approvals: boolean, search = '', departmentId?: string, year?: number) {
  const [filter, setFilter] = useState<LeaveFilter>(approvals ? 'PENDING' : 'ALL');
  const [data, setData] = useState<MyLeaveList | LeaveApprovalList | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState('');
  const focused = useRef(false), ticket = useRef(0), appendBusy = useRef(false);
  const load = useCallback(async (page = 1) => {
    const id = ++ticket.current, version = getAuthSessionVersion();
    if (page === 1) setLoading(true); else setMoreLoading(true);
    setError('');
    try {
      const result = approvals ? leaveData(await leaveService.getApprovals(filter, page, search, departmentId)) : leaveData(await leaveService.getMine(filter, page, 20, search, year));
      if (!focused.current || ticket.current !== id || version !== getAuthSessionVersion()) return;
      setData(previous => page === 1 || !previous ? result : {
        ...result, requests: [...previous.requests, ...result.requests.filter(item => !previous.requests.some(old => old.id === item.id))],
      });
    } catch (cause) {
      if (!focused.current || ticket.current !== id || version !== getAuthSessionVersion()) return;
      if (isAxiosError(cause) && [401, 403].includes(cause.response?.status || 0)) setData(null);
      setError(leaveError(cause));
    } finally {
      if (focused.current && ticket.current === id) { setLoading(false); setMoreLoading(false); }
      appendBusy.current = false;
    }
  }, [approvals, filter, search, departmentId, year]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    // Status counts and personal balances belong to the whole query, not the
    // selected status. Keep that snapshot while replacing only the list.
    setData(previous => previous ? {
      ...previous, requests: [], pagination: { ...previous.pagination, hasMore: false },
    } : null);
    void load();
    return () => { focused.current = false; ticket.current++; };
  }, [load]));
  const loadMore = () => {
    if (appendBusy.current || loading || !data?.pagination.hasMore) return;
    appendBusy.current = true;
    void load(data.pagination.page + 1);
  };
  return { data, loading, moreLoading, error, filter, setFilter, reload: load, loadMore };
}
