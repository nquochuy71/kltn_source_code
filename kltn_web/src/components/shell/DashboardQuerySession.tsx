"use client";

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { DashboardQueryCache, type DashboardDataScope } from "@/lib/dashboard-query-cache";

const DashboardQueryContext = createContext<DashboardQueryCache | null>(null);
const serverSnapshot = () => undefined;

export function DashboardQuerySession({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new DashboardQueryCache());
  return <DashboardQueryContext.Provider value={cache}>{children}</DashboardQueryContext.Provider>;
}

export function useDashboardQueryCache() {
  return useContext(DashboardQueryContext);
}

export function useDashboardQuery<T>(scope: DashboardDataScope, query: string, fetchData: () => Promise<T>, refreshOnEntry: boolean | "manual" = false, version?: string) {
  const cache = useDashboardQueryCache();
  const key = `${scope}:${query}`;
  const subscribe = useCallback((listener: () => void) => cache?.subscribe(key, listener) ?? (() => {}), [cache, key]);
  const read = useCallback(() => cache?.read<T>(key, version), [cache, key, version]);
  const snapshot = useSyncExternalStore(subscribe, read, serverSnapshot);
  const revision = snapshot?.revision ?? 0;
  const load = useCallback((force = false) => cache?.load(key, fetchData, force, version), [cache, key, fetchData, version]);

  useEffect(() => {
    if (refreshOnEntry === "manual") return;
    void load(refreshOnEntry);
    const onFocus = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [load, refreshOnEntry]);

  useEffect(() => {
    if (revision > 0 && refreshOnEntry !== "manual") void load();
  }, [load, refreshOnEntry, revision]);

  return {
    data: snapshot?.data,
    error: snapshot?.error,
    loading: snapshot?.data === undefined && !snapshot?.error,
    pending: snapshot?.pending ?? false,
    refreshing: snapshot?.data !== undefined && snapshot.pending,
    reload: () => load(true),
  };
}
