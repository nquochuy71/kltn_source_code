export type DashboardDataScope = "finance" | "calendar" | "work" | "sales" | "work-priority" | "customers" | "contracts";

type Snapshot<T> = {
  data?: T;
  error?: string;
  pending: boolean;
  revision: number;
};

type Entry = {
  snapshot: Snapshot<unknown>;
  updatedAt: number;
  version?: string;
  request?: Promise<void>;
};

const FRESH_FOR_MS = 30_000;
const MAX_ENTRIES = 24;

// One instance per authenticated layout, with a separate result for each query key.
export class DashboardQueryCache {
  private entries = new Map<string, Entry>();
  private listeners = new Map<string, Set<() => void>>();

  read<T>(key: string, version?: string) {
    const entry = this.entries.get(key);
    if (!entry || entry.version !== version) return undefined;
    return entry.snapshot as Snapshot<T>;
  }

  subscribe(key: string, listener: () => void) {
    const listeners = this.listeners.get(key) ?? new Set();
    this.listeners.set(key, listeners);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(key);
    };
  }

  load<T>(key: string, fetchData: () => Promise<T>, force = false, version?: string): Promise<void> {
    const previous = this.entries.get(key);
    if (previous && previous.version === version) {
      if (previous.request) return previous.request;
      if (!force && previous.snapshot.data !== undefined && Date.now() - previous.updatedAt < FRESH_FOR_MS) {
        return Promise.resolve();
      }
    }

    const revision = previous?.snapshot.revision ?? 0;
    const entry: Entry = {
      snapshot: { data: previous?.version === version ? previous?.snapshot.data : undefined, pending: true, revision },
      updatedAt: 0,
      version,
    };
    entry.request = Promise.resolve().then(fetchData).then((data) => {
      entry.snapshot = { data, pending: false, revision };
      entry.updatedAt = Date.now();
    }, (error: unknown) => {
      entry.snapshot = {
        error: error instanceof Error ? error.message : "Không thể tải dữ liệu. Vui lòng thử lại.",
        pending: false,
        revision,
      };
    }).finally(() => {
      if (this.entries.get(key) !== entry) return;
      entry.request = undefined;
      this.listeners.get(key)?.forEach((listener) => listener());
      if (this.entries.size > MAX_ENTRIES) {
        const inactive = [...this.entries].find(([candidate, value]) => !value.request && !this.listeners.has(candidate));
        if (inactive) this.entries.delete(inactive[0]);
      }
    });
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.listeners.get(key)?.forEach((listener) => listener());
    return entry.request;
  }

  invalidate(...scopes: DashboardDataScope[]) {
    this.resetScopes(scopes, false);
  }

  markStale(...scopes: DashboardDataScope[]) {
    this.resetScopes(scopes, true);
  }

  private resetScopes(scopes: DashboardDataScope[], keepVisibleData: boolean) {
    for (const [key, entry] of this.entries) {
      if (!scopes.some((scope) => key.startsWith(`${scope}:`))) continue;
      const listeners = this.listeners.get(key);
      if (!listeners) {
        this.entries.delete(key);
        continue;
      }
      this.entries.set(key, {
        snapshot: {
          data: keepVisibleData ? entry.snapshot.data : undefined,
          pending: false,
          revision: entry.snapshot.revision + 1,
        },
        updatedAt: -Infinity,
        version: entry.version,
      });
      listeners.forEach((listener) => listener());
    }
  }
}
