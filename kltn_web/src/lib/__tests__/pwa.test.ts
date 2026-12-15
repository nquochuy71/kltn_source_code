import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import manifest from "@/app/manifest";
describe("PWA infrastructure", () => {
  it("uses real routes and correctly sized installation icons", () => {
    const value = manifest();
    expect(value).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone" });
    expect(value.shortcuts?.map(s => s.url)).toEqual(["/", "/work", "/notifications"]);
    for (const [name, size] of [["icon-192x192.png", 192], ["icon-512x512.png", 512], ["icon-maskable-512x512.png", 512], ["apple-touch-icon.png", 180]] as const) {
      const png = readFileSync(`public/icons/${name}`);
      expect(png.readUInt32BE(16)).toBe(size); expect(png.readUInt32BE(20)).toBe(size);
    }
  });
  function worker() {
    const handlers: Record<string, (event: unknown) => void> = {};
    const clients = { claim: vi.fn(), matchAll: vi.fn().mockResolvedValue([]), openWindow: vi.fn() };
    const registration = { showNotification: vi.fn() };
    const navigator = { setAppBadge: vi.fn(), clearAppBadge: vi.fn() };
    const fetch = vi.fn().mockResolvedValue({ ok: false });
    runInNewContext(readFileSync("public/sw.js", "utf8"), { self: {
      addEventListener: (name: string, fn: typeof handlers[string]) => { handlers[name] = fn; },
      skipWaiting: vi.fn(), clients, registration, navigator, location: { origin: "https://erp.test" },
    }, URL, AbortSignal, fetch });
    function send(type: string, data: object) {
      let pending: Promise<unknown> = Promise.resolve();
      handlers[type]({ ...data, waitUntil: (p: Promise<unknown>) => { pending = p; } });
      return pending;
    }
    return { handlers, clients, registration, navigator, fetch, send };
  }
  const binding = { id: "notification-a", subscriptionId: "subscription-a" };
  const push = { data: { json: () => ({ body: "Nội dung", data: binding }) } };
  const click = { notification: { close: vi.fn(), data: binding } };
  const ok = (payload: object) => ({ ok: true, json: async () => payload });

  it("does not intercept/cache any network or mutation request", () => {
    expect(Object.keys(worker().handlers).sort()).toEqual(["activate", "install", "message", "notificationclick", "push"]);
  });
  it("uses the authenticated count for a background push and ignores an old binding", async () => {
    const { send, navigator, fetch, registration } = worker();
    fetch.mockResolvedValueOnce(ok({ badgeCount: 3, deliver: true }));
    await send("push", push);
    expect(navigator.setAppBadge).toHaveBeenCalledWith(3);
    expect(registration.showNotification).toHaveBeenCalledWith("Thông báo ERP", expect.objectContaining({ body: "Nội dung" }));
    await send("push", push);
    expect(navigator.setAppBadge).toHaveBeenCalledTimes(1);
    expect(registration.showNotification).toHaveBeenCalledTimes(1);
  });
  it("does not restore the badge from a push sent before the notification was seen", async () => {
    const { send, navigator, fetch, registration } = worker();
    fetch.mockResolvedValueOnce(ok({ badgeCount: 0, deliver: false }));
    await send("push", push);
    expect(navigator.clearAppBadge).toHaveBeenCalledOnce();
    expect(registration.showNotification).not.toHaveBeenCalled();
  });
  it("marks only the clicked notification and reuses the existing window", async () => {
    const { send, clients, fetch, navigator } = worker();
    const client = { url: "https://erp.test/work", focused: true, navigate: vi.fn(), focus: vi.fn(), postMessage: vi.fn() };
    clients.matchAll.mockResolvedValue([client]);
    fetch.mockResolvedValueOnce(ok({ badgeCount: 2, link: "/notifications" }));
    await send("notificationclick", click);
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: "POST", body: JSON.stringify({ notificationId: binding.id, subscriptionId: binding.subscriptionId }) });
    expect(navigator.setAppBadge).toHaveBeenCalledWith(2);
    expect(client.postMessage).toHaveBeenCalledWith({ type: "NOTIFICATIONS_CHANGED" });
    expect(client.navigate).toHaveBeenCalledWith("https://erp.test/notifications?notificationClick=1");
    expect(client.focus).toHaveBeenCalled();
  });
  it("opens a neutral page on a cross-account click or an external destination", async () => {
    const { send, clients, fetch, navigator } = worker();
    await send("notificationclick", click);
    expect(navigator.clearAppBadge).not.toHaveBeenCalled();
    expect(navigator.setAppBadge).not.toHaveBeenCalled();
    expect(clients.openWindow).toHaveBeenCalledWith("https://erp.test/");
    fetch.mockResolvedValueOnce(ok({ badgeCount: 0, link: "https://other.test/path" }));
    await send("notificationclick", click);
    expect(clients.openWindow).toHaveBeenLastCalledWith("https://erp.test/");
  });
  it("ignores logout from an old account after another account has updated the icon", async () => {
    const { send, navigator, fetch } = worker();
    fetch.mockResolvedValueOnce(ok({ account: "b", badgeCount: 3 }));
    await send("message", { data: { type: "NOTIFICATION_BADGE_REFRESH", account: "b" } });
    await send("message", { data: { type: "NOTIFICATION_BADGE_CLEAR", account: "a" } });
    expect(navigator.setAppBadge).toHaveBeenCalledWith(3);
    expect(navigator.clearAppBadge).not.toHaveBeenCalled();
  });
  it("invalidates a background request in flight when signing out", async () => {
    const { send, navigator, fetch, registration } = worker();
    let respond!: (response: unknown) => void;
    fetch.mockImplementationOnce(() => new Promise((resolve) => { respond = resolve; }));
    const pending = send("push", push);
    await Promise.resolve();
    const logout = send("message", { data: { type: "NOTIFICATION_BADGE_CLEAR" } });
    respond(ok({ badgeCount: 9, deliver: true }));
    await Promise.all([pending, logout]);
    expect(navigator.setAppBadge).not.toHaveBeenCalled();
    expect(navigator.clearAppBadge).toHaveBeenCalledOnce();
    expect(registration.showNotification).not.toHaveBeenCalled();
  });
});
