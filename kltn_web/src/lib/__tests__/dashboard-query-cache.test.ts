import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardQueryCache } from "../dashboard-query-cache";

const key = "finance:summary:2026-12";

afterEach(() => vi.useRealTimers());

describe("dashboard query cache", () => {
  it("reuses a recent result and keeps it visible while a stale result refreshes", async () => {
    vi.useFakeTimers();
    const cache = new DashboardQueryCache();
    const load = vi.fn().mockResolvedValueOnce(100).mockResolvedValueOnce(200);

    await cache.load(key, load);
    await cache.load(key, load);
    expect(load).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(30_000);
    const refresh = cache.load(key, load);
    expect(cache.read(key)).toMatchObject({ data: 100, pending: true });
    await refresh;
    expect(cache.read(key)).toMatchObject({ data: 200, pending: false });
  });

  it("isolates parallel queries by key and deduplicates identical reads", async () => {
    const cache = new DashboardQueryCache();
    const load = vi.fn().mockResolvedValue(100);
    const otherKey = "finance:summary:2026-11";
    const request = cache.load(key, load);
    expect(cache.load(key, load)).toBe(request);
    await Promise.all([request, cache.load(otherKey, async () => 75)]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(cache.read(key)?.data).toBe(100);
    expect(cache.read(otherKey)?.data).toBe(75);
  });

  it("discards pre-mutation responses and keeps other scopes intact", async () => {
    const cache = new DashboardQueryCache();
    const notify = vi.fn();
    const unsubscribe = cache.subscribe(key, notify);
    let finishOld: (value: number) => void = () => {};
    const old = cache.load(key, () => new Promise<number>((resolve) => { finishOld = resolve; }));
    const calendarKey = "calendar:scope-1";
    await cache.load(calendarKey, async () => ["appointment"]);

    cache.invalidate("finance");
    expect(cache.read(key)).toMatchObject({ revision: 1, pending: false });
    expect(cache.read(key)?.data).toBeUndefined();
    expect(cache.read(calendarKey)?.data).toEqual(["appointment"]);
    await cache.load(key, async () => 200);
    finishOld(100);
    await old;
    expect(cache.read(key)?.data).toBe(200);
    expect(notify).toHaveBeenCalled();
    unsubscribe();
  });

  it("removes cached values when a recheck fails and supports retrying", async () => {
    const cache = new DashboardQueryCache();
    await cache.load(key, async () => 100);
    await cache.load(key, async () => { throw new Error("Không có quyền"); }, true);
    expect(cache.read(key)).toMatchObject({ pending: false, error: "Không có quyền" });
    expect(cache.read(key)?.data).toBeUndefined();
    await cache.load(key, async () => 150, true);
    expect(cache.read(key)).toMatchObject({ pending: false, data: 150 });
  });

  it("reuses matching sales views and ignores requests started before a record change", async () => {
    const cache = new DashboardQueryCache();
    const list = 'customers:{"scope":"MINE","page":"2"}';
    const detail = "contracts:detail:ct-1";
    await cache.load(list, async () => ["Hồ sơ trước khi sửa"], false, "v1");
    await cache.load(detail, async () => "Hợp đồng nháp", false, "v1");

    let completeOld!: (data: string) => void;
    const old = cache.load(detail, () => new Promise<string>((resolve) => { completeOld = resolve; }), true, "v1");
    expect(cache.read(detail, "v1")).toMatchObject({ data: "Hợp đồng nháp", pending: true });
    expect(cache.read(list, "v2")).toBeUndefined();

    const updated = vi.fn().mockResolvedValue("Đã kích hoạt");
    await cache.load(detail, updated, false, "v2");
    completeOld("Phản hồi cũ");
    await old;

    expect(cache.read(detail, "v1")).toBeUndefined();
    expect(cache.read(detail, "v2")).toMatchObject({ data: "Đã kích hoạt", pending: false });
    expect(updated).toHaveBeenCalledOnce();
  });

  it("keeps the open work list visible while invalidating a previous filter and an outdated response", async () => {
    const cache = new DashboardQueryCache();
    const active = "work:all";
    const inactive = "work:2026-11";
    const sales = "sales:pipeline";
    const unsubscribe = cache.subscribe(active, vi.fn());
    await Promise.all([
      cache.load(active, async () => ["Việc đang làm"]),
      cache.load(inactive, async () => ["Việc kỳ trước"]),
      cache.load(sales, async () => ["Cơ hội mới"]),
    ]);
    let finishOld!: (value: string[]) => void;
    const old = cache.load(active, () => new Promise<string[]>((resolve) => { finishOld = resolve; }), true);
    await Promise.resolve();

    cache.markStale("work");
    expect(cache.read(active)).toMatchObject({ data: ["Việc đang làm"], pending: false, revision: 1 });
    expect(cache.read(inactive)).toBeUndefined();
    expect(cache.read(sales)?.data).toEqual(["Cơ hội mới"]);

    const readCurrent = vi.fn().mockResolvedValue(["Việc đã hoàn tất"]);
    const current = cache.load(active, readCurrent);
    expect(cache.read(active)).toMatchObject({ data: ["Việc đang làm"], pending: true });
    expect(cache.load(active, readCurrent, true)).toBe(current);
    await current;
    finishOld(["Phản hồi cũ"]);
    await old;
    expect(cache.read(active)).toMatchObject({ data: ["Việc đã hoàn tất"], pending: false });
    expect(readCurrent).toHaveBeenCalledOnce();
    unsubscribe();
  });
});
