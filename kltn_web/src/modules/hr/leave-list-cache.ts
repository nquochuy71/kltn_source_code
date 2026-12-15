import { WebLeaveError } from "./leave-web-client";
import type { WebLeaveStatusFilter } from "./leave-display";
import type { LeaveApprovalQueue } from "./leave-service";

export type LeaveListViewState = {
  filter: WebLeaveStatusFilter | "DRAFT"; search: string; departmentId: string; year: number;
  queue?: LeaveApprovalQueue;
  scrollTop: number; scrollLeft: number;
};
export type LeaveListSnapshot<T> = {
  data?: T; error?: unknown; fetching: boolean; more: boolean;
  updatedAt: number; revision: number; invalidated: boolean;
};

// One instance per authenticated layout; never persisted to browser storage.
export class LeaveListCache {
  private entries = new Map<string, LeaveListSnapshot<unknown>>();
  private pending = new Map<string, Promise<void>>();
  private tickets = new Map<string, symbol>();
  private listeners = new Set<() => void>();
  private activeKeys = new Map<string, number>();
  private views = new Map<string, LeaveListViewState>();
  private revoked = false;
  private denied?: LeaveListSnapshot<never>;

  subscribe = (key: string, listener: () => void) => {
    this.listeners.add(listener); this.activeKeys.set(key, (this.activeKeys.get(key) ?? 0) + 1);
    return () => {
      this.listeners.delete(listener);
      const remaining = (this.activeKeys.get(key) ?? 1) - 1;
      if (remaining) this.activeKeys.set(key, remaining); else this.activeKeys.delete(key);
    };
  };
  read<T>(key: string) { return (this.denied ?? this.entries.get(key)) as LeaveListSnapshot<T> | undefined; }
  getView(scope: string) { return this.views.get(scope); }
  setView(scope: string, value: LeaveListViewState) { this.views.set(scope, value); }
  private emit() { this.listeners.forEach(listener => listener()); }

  load<T>(key: string, loader: (previous?: T) => Promise<T>, options: { force?: boolean; more?: boolean } = {}): Promise<void> {
    if (this.revoked) return Promise.resolve();
    const running = this.pending.get(key);
    if (running) return running;
    const previous = this.read<T>(key);
    if (!options.force && previous?.data !== undefined && !previous.invalidated && Date.now() - previous.updatedAt < 60_000) return Promise.resolve();
    const ticket = Symbol(key);
    this.tickets.set(key, ticket);
    this.entries.set(key, { ...previous, fetching: true, more: Boolean(options.more), error: undefined,
      revision: previous?.revision ?? 0, updatedAt: previous?.updatedAt ?? 0, invalidated: previous?.invalidated ?? false });
    const operation = Promise.resolve().then(() => loader(previous?.data)).then(data => {
      if (this.tickets.get(key) !== ticket) return;
      this.entries.delete(key);
      this.entries.set(key, { data, fetching: false, more: false, updatedAt: Date.now(), revision: previous?.revision ?? 0, invalidated: false });
      if (this.entries.size > 24) {
        const oldest = [...this.entries.keys()].find(value => value !== key && !this.pending.has(value) && !this.activeKeys.has(value));
        if (oldest) { this.entries.delete(oldest); this.tickets.delete(oldest); }
      }
    }).catch(error => {
      if (this.tickets.get(key) !== ticket) return;
      if (error instanceof WebLeaveError && ["FORBIDDEN", "UNAUTHORIZED"].includes(error.code)) {
        this.revoked = true;
        this.denied = { error, fetching: false, more: false, updatedAt: 0, revision: 0, invalidated: false };
        this.tickets.clear(); this.pending.clear(); this.views.clear();
        for (const [entryKey, entry] of this.entries) this.entries.set(entryKey, { ...entry, data: undefined, error, fetching: false, more: false });
      } else this.entries.set(key, { ...this.entries.get(key)!, error, fetching: false, more: false });
    }).finally(() => {
      if (this.pending.get(key) === operation) this.pending.delete(key);
      this.emit();
    });
    this.pending.set(key, operation);
    this.emit();
    return operation;
  }

  invalidate = () => {
    this.revoked = false; this.denied = undefined;
    this.tickets.clear(); this.pending.clear();
    for (const [key, entry] of this.entries) this.entries.set(key, { ...entry, invalidated: true, fetching: false, more: false, revision: entry.revision + 1 });
    this.emit();
  };
}
