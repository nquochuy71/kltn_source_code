// No fetch handler or CacheStorage: authenticated pages, API and actions remain network-only.
self.addEventListener("install", event => { event.waitUntil(self.skipWaiting()); });
self.addEventListener("activate", event => { event.waitUntil(self.clients.claim()); });

let badgeQueue = Promise.resolve();
let badgeGeneration = 0;
let signedOut = false;
let activeAccount;

function enqueue(work) {
  const generation = badgeGeneration;
  const run = badgeQueue.then(() => work(() => generation === badgeGeneration));
  badgeQueue = run.catch(() => {});
  return badgeQueue;
}

async function applyBadge(count) {
  if (!Number.isSafeInteger(count) || count < 0) return;
  try {
    if (count === 0 && typeof self.navigator?.clearAppBadge === "function") await self.navigator.clearAppBadge();
    else await self.navigator?.setAppBadge?.(Math.min(count, 99));
  } catch { /* The browser or OS may disable badging. */ }
}

async function badgeRequest(query, body) {
  try {
    const url = new URL("/api/notifications/badge", self.location.origin);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}

async function notifyWindows() {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of windows) client.postMessage({ type: "NOTIFICATIONS_CHANGED" });
}

self.addEventListener("message", event => {
  const { type, account } = event.data ?? {};
  if (type === "NOTIFICATION_BADGE_CLEAR") {
    if (account && activeAccount && activeAccount !== account) return;
    badgeGeneration++;
    signedOut = true;
    event.waitUntil(enqueue(async () => {
      await applyBadge(0);
      const notifications = await self.registration.getNotifications?.() ?? [];
      for (const notification of notifications) notification.close();
    }));
  } else if (type === "NOTIFICATION_BADGE_REFRESH" && typeof account === "string") {
    event.waitUntil(enqueue(async (current) => {
      if (!current()) return;
      const result = await badgeRequest({ account });
      if (!result || !current()) return;
      signedOut = false;
      activeAccount = result.account;
      await applyBadge(result.badgeCount);
    }));
  }
});

self.addEventListener("push", event => {
  let payload;
  try { payload = event.data.json(); } catch { return; }
  const { id, subscriptionId } = payload?.data ?? {};
  if (typeof id !== "string" || typeof subscriptionId !== "string") return;
  event.waitUntil(enqueue(async (current) => {
    if (signedOut || !current()) return;
    const result = await badgeRequest({ subscriptionId, notificationId: id });
    if (!result || !current()) return;
    activeAccount = result.account;
    await applyBadge(result.badgeCount);
    if (!result.deliver || !current()) return;
    await self.registration.showNotification(payload.title || "Thông báo ERP", {
      body: payload.body, icon: "/icons/icon-192x192.png", tag: id, data: { id, subscriptionId },
    });
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(enqueue(async (current) => {
    const { id, subscriptionId } = event.notification.data ?? {};
    let link = "/";
    if (!signedOut && current() && typeof id === "string" && typeof subscriptionId === "string") {
      const result = await badgeRequest({}, { notificationId: id, subscriptionId });
      if (result && current()) {
        activeAccount = result.account;
        link = result.link || link;
        await applyBadge(result.badgeCount);
        await notifyWindows();
      }
    }
    let target = new URL("/", self.location.origin);
    if (current()) {
      try {
        const candidate = new URL(link, self.location.origin);
        if (candidate.origin === self.location.origin) {
          if (candidate.pathname.replace(/\/$/, "") === "/notifications") candidate.searchParams.set("notificationClick", "1");
          target = candidate;
        }
      } catch { /* Fall back to the app home. */ }
    }
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows.sort((a, b) => Number(b.focused) - Number(a.focused))) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      try { await client.navigate(target.href); return await client.focus(); } catch { /* Try another window. */ }
    }
    return self.clients.openWindow(target.href);
  }));
});
