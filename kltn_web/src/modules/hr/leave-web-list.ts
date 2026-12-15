"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { getMyLeaveRequestsAction, getLeaveApprovalRequestsAction } from "./leave-actions";
import { getLeaveDraftsAction } from "./leave-draft-actions";
import { leaveActionData, leaveErrorMessage } from "./leave-web-client";
import { useLeaveListCache } from "./components/LeaveListSession";
import type { WebLeaveStatusFilter } from "./leave-display";
import type { LeaveApprovalListItem, LeaveApprovalQueue } from "./leave-service";

type MyData = Extract<Awaited<ReturnType<typeof getMyLeaveRequestsAction>>, { success: true }>["data"];
type ApprovalData = Extract<Awaited<ReturnType<typeof getLeaveApprovalRequestsAction>>, { success: true }>["data"];
export type WebLeaveListData = {
  requests: LeaveApprovalListItem[]; counts: MyData["counts"]; pagination: MyData["pagination"];
  personal?: MyData; departments?: ApprovalData["departments"]; approvalCounts?: ApprovalData["approvalCounts"];
};

const serverSnapshot = () => undefined;
function useCachedPages<T extends { pagination: { page: number; hasMore: boolean } }>(key: string,
  fetchPage: (page: number) => Promise<T>, merge: (previous: T, next: T) => T, enabled = true) {
  const cache = useLeaveListCache();
  const subscribe = useCallback((listener: () => void) => cache.subscribe(key, listener), [cache, key]);
  const snapshot = useSyncExternalStore(subscribe, useCallback(() => enabled ? cache.read<T>(key) : undefined, [cache, key, enabled]), serverSnapshot);
  const revision = snapshot?.revision ?? 0;
  const reload = useCallback(() => cache.load<T>(key, async previous => {
    let data = await fetchPage(1);
    const pages = previous?.pagination.page ?? 1;
    for (let page = 2; page <= pages && data.pagination.hasMore; page++) data = merge(data, await fetchPage(page));
    return data;
  }), [cache, key, fetchPage, merge]);
  useEffect(() => {
    if (!enabled) return;
    void reload();
    const onFocus = () => { if (document.visibilityState === "visible") void reload(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => { window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus); };
  }, [enabled, reload, revision]);
  const loadMore = async () => {
    const current = cache.read<T>(key);
    if (!enabled || current?.fetching || current?.invalidated || !current?.data?.pagination.hasMore) return;
    await cache.load<T>(key, async previous => merge(previous!, await fetchPage(previous!.pagination.page + 1)), { force: true, more: true });
  };
  return { data: snapshot?.data, current: snapshot?.data !== undefined, loading: enabled && !snapshot?.data && !snapshot?.error,
    refreshing: Boolean(snapshot?.data && snapshot.fetching && !snapshot.more),
    error: snapshot?.error ? leaveErrorMessage(snapshot.error) : "", moreLoading: Boolean(snapshot?.fetching && snapshot.more), loadMore };
}

const mergeRequests = (previous: WebLeaveListData, next: WebLeaveListData): WebLeaveListData => ({ ...next,
  requests: [...previous.requests, ...next.requests.filter(item => !previous.requests.some(old => old.id === item.id))] });

export function useWebLeaveList(input: { reviewing: boolean; status: WebLeaveStatusFilter; search: string; departmentId: string; year: number; queue?: LeaveApprovalQueue }) {
  const { reviewing, status, search, departmentId, year, queue } = input;
  const key = JSON.stringify(["requests", reviewing, status, search, departmentId, year, queue]);
  const fetchPage = useCallback(async (page: number): Promise<WebLeaveListData> => {
    if (reviewing) return leaveActionData(await getLeaveApprovalRequestsAction(status, { page, search, departmentId: departmentId || undefined, queue }));
    const data = leaveActionData(await getMyLeaveRequestsAction(status, year, { page, search }));
    return { ...data, personal: data };
  }, [reviewing, status, search, departmentId, year, queue]);
  return useCachedPages(key, fetchPage, mergeRequests);
}

type DraftData = Extract<Awaited<ReturnType<typeof getLeaveDraftsAction>>, { success: true }>["data"];
const mergeDrafts = (previous: DraftData, next: DraftData): DraftData => ({ ...next,
  drafts: [...previous.drafts, ...next.drafts.filter(item => !previous.drafts.some(old => old.id === item.id))] });
export function useWebLeaveDrafts(search: string, enabled: boolean) {
  const fetchPage = useCallback(async (page: number) => leaveActionData(await getLeaveDraftsAction({ search, page })), [search]);
  return useCachedPages(JSON.stringify(["drafts", search]), fetchPage, mergeDrafts, enabled);
}
