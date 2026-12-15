import { afterEach, describe, expect, it, vi } from "vitest";
import { LeaveListCache } from "../leave-list-cache";
import { WebLeaveError } from "../leave-web-client";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
afterEach(() => vi.useRealTimers());

describe("leave list session cache", () => {
  it("reuses fresh results after leaving and returning to the list", async () => {
    const cache = new LeaveListCache(), read = vi.fn().mockResolvedValue({ rows: ["one"] });
    await cache.load("personal", read);
    const snapshot = cache.read("personal");
    await cache.load("personal", read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(cache.read("personal")).toBe(snapshot);
  });
  it("deduplicates simultaneous reads, including a remount while loading", async () => {
    const cache = new LeaveListCache(), pending = deferred<string>(), loader = vi.fn(() => pending.promise);
    const first = cache.load("list", loader), second = cache.load("list", loader);
    expect(first).toBe(second);
    pending.resolve("ready"); await first;
    expect(loader).toHaveBeenCalledTimes(1);
  });
  it("refreshes stale data without removing visible rows", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-07T00:00:00Z"));
    const cache = new LeaveListCache(); await cache.load("list", async () => "old");
    vi.setSystemTime(new Date("2026-11-07T00:01:01Z"));
    const pending = deferred<string>(), operation = cache.load("list", () => pending.promise);
    expect(cache.read("list")).toMatchObject({ data: "old", fetching: true });
    pending.resolve("new"); await operation;
    expect(cache.read("list")).toMatchObject({ data: "new", fetching: false });
  });
  it("invalidates personal, approval and draft queries after a mutation", async () => {
    const cache = new LeaveListCache();
    for (const key of ["personal", "approval", "drafts"]) await cache.load(key, async () => key);
    cache.invalidate();
    for (const key of ["personal", "approval", "drafts"]) expect(cache.read(key)).toMatchObject({ data: key, invalidated: true, revision: 1 });
    const loader = vi.fn().mockResolvedValue("new"); await cache.load("personal", loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });
  it("ignores the pre-mutation response when a newer request finishes first", async () => {
    const cache = new LeaveListCache(), old = deferred<string>();
    const first = cache.load("list", () => old.promise);
    cache.invalidate(); await cache.load("list", async () => "approved");
    old.resolve("pending"); await first;
    expect(cache.read("list")?.data).toBe("approved");
  });
  it("allows manual refresh before the freshness window expires", async () => {
    const cache = new LeaveListCache(), loader = vi.fn().mockResolvedValue("rows");
    await cache.load("list", loader); cache.invalidate(); await cache.load("list", loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });
  it("retains loaded pages and supplies them to the next refresh", async () => {
    const cache = new LeaveListCache(), pages = { pagination: { page: 3 }, rows: ["one", "two", "three"] };
    await cache.load("list", async () => pages);
    cache.invalidate();
    const loader = vi.fn(async previous => previous); await cache.load("list", loader);
    expect(loader).toHaveBeenCalledWith(pages);
  });
  it("keeps existing data on network failure and permits retry", async () => {
    const cache = new LeaveListCache(); await cache.load("list", async () => "saved"); cache.invalidate();
    await cache.load("list", async () => { throw new Error("offline"); });
    expect(cache.read("list")).toMatchObject({ data: "saved", fetching: false });
    await cache.load("list", async () => "restored");
    expect(cache.read("list")?.data).toBe("restored");
  });
  it.each(["UNAUTHORIZED", "FORBIDDEN"])("removes all cached data on %s and ignores other pending results", async code => {
    const cache = new LeaveListCache(), pending = deferred<string>();
    await cache.load("personal", async () => "private");
    const other = cache.load("approval", () => pending.promise);
    await cache.load("denied", async () => { throw new WebLeaveError("denied", code); });
    pending.resolve("also private"); await other;
    for (const key of ["personal", "approval", "new-filter"]) {
      expect(cache.read(key)?.data).toBeUndefined(); expect(cache.read(key)?.error).toBeInstanceOf(WebLeaveError);
    }
  });
  it("does not share account data or filters between session instances", async () => {
    const first = new LeaveListCache(), second = new LeaveListCache();
    await first.load("personal", async () => "account one");
    first.setView("personal", { filter: "APPROVED", search: "annual", departmentId: "dept", year: 2025, scrollTop: 480, scrollLeft: 100 });
    expect(second.read("personal")).toBeUndefined(); expect(second.getView("personal")).toBeUndefined();
    expect(first.getView("personal")).toMatchObject({ year: 2025, scrollTop: 480, scrollLeft: 100 });
    expect(first.getView("approval")).toBeUndefined();
  });
  it("retries after access failure only when explicitly refreshed, without restoring old data", async () => {
    const cache = new LeaveListCache(); await cache.load("list", async () => "old private rows");
    await cache.load("denied", async () => { throw new WebLeaveError("expired", "UNAUTHORIZED"); });
    const loader = vi.fn().mockResolvedValue("newly authorized rows");
    await cache.load("list", loader); expect(loader).not.toHaveBeenCalled();
    cache.invalidate(); expect(cache.read("list")?.data).toBeUndefined();
    await cache.load("list", loader); expect(cache.read("list")?.data).toBe("newly authorized rows");
  });
  it("bounds inactive queries while retaining visible and pending lists", async () => {
    const cache = new LeaveListCache(), listener = vi.fn(), unsubscribe = cache.subscribe("visible", listener);
    await cache.load("visible", async () => "keep");
    for (let i = 0; i < 30; i++) await cache.load(`filter-${i}`, async () => i);
    expect(cache.read("visible")?.data).toBe("keep"); expect(cache.read("filter-0")).toBeUndefined();
    unsubscribe(); expect(listener).toHaveBeenCalled();
  });
});
