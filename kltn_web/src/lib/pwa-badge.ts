type BadgeNavigator = Navigator & {
  setAppBadge?: (count: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

let badgeQueue = Promise.resolve();
let suspended = false;

function writeWindowBadge(count: number) {
  badgeQueue = badgeQueue.then(async () => {
    const browser = navigator as BadgeNavigator;
    const value = suspended ? 0 : count;
    if (value === 0 && typeof browser.clearAppBadge === "function") await browser.clearAppBadge();
    else if (typeof browser.setAppBadge === "function") await browser.setAppBadge(Math.min(value, 99));
  }).catch(() => {});
}

export function resumeAppBadge() { suspended = false; }

export function syncAppBadge(account: string, count: number) {
  if (suspended || !Number.isSafeInteger(count) || count < 0) return;
  const worker = navigator.serviceWorker?.controller;
  if (worker) worker.postMessage({ type: "NOTIFICATION_BADGE_REFRESH", account });
  else writeWindowBadge(count);
}

export function clearAppBadge(account?: string) {
  suspended = true;
  navigator.serviceWorker?.controller?.postMessage({ type: "NOTIFICATION_BADGE_CLEAR", account });
  writeWindowBadge(0);
}

const changeKey = "kltn:notifications:changed";
const channelName = "kltn-notifications";

export function broadcastNotificationChange(kind: "changed" | "logout" = "changed", account?: string) {
  const change = { kind, account };
  window.dispatchEvent(new CustomEvent("notifications:changed", { detail: change }));
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage(change);
    channel.close();
  } else {
    try { localStorage.setItem(changeKey, JSON.stringify([change, Date.now(), Math.random()])); } catch { /* Storage is optional. */ }
  }
}

export function subscribeNotificationChanges(account: string, refresh: () => void, logout?: () => void) {
  const onChange = (change?: { kind?: string; account?: string }) => {
    if (change?.kind === "logout") {
      if (change.account && change.account !== account) return;
      clearAppBadge(account);
      logout?.();
    }
    else if (!suspended) refresh();
  };
  const onLocal = (event: Event) => onChange((event as CustomEvent).detail);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== changeKey || !event.newValue) return;
    try { onChange(JSON.parse(event.newValue)[0]); } catch { /* Ignore invalid messages. */ }
  };
  const onWorker = (event: MessageEvent) => {
    if (event.data?.type === "NOTIFICATIONS_CHANGED") onChange();
  };
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName);
  if (channel) channel.onmessage = (event) => onChange(event.data);
  window.addEventListener("notifications:changed", onLocal);
  window.addEventListener("storage", onStorage);
  navigator.serviceWorker?.addEventListener("message", onWorker);
  return () => {
    channel?.close();
    window.removeEventListener("notifications:changed", onLocal);
    window.removeEventListener("storage", onStorage);
    navigator.serviceWorker?.removeEventListener("message", onWorker);
  };
}

export function notificationDestination(link: string | null) {
  if (!link?.startsWith("/") || link.startsWith("//")) return null;
  const target = new URL(link, window.location.origin);
  if (target.origin !== window.location.origin) return null;
  if (target.pathname.replace(/\/$/, "") === "/notifications") target.searchParams.set("notificationClick", "1");
  return target.pathname + target.search + target.hash;
}
