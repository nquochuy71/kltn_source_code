"use client";

import { useState, useEffect, useRef, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  Settings2, Archive, ArrowUpRight, CheckCircle2, BriefcaseBusiness,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  CheckCheck,
  Clock,
  AlertCircle,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { broadcastNotificationChange, notificationDestination, subscribeNotificationChanges, resumeAppBadge, syncAppBadge } from "@/lib/pwa-badge";
import { toast } from "sonner";
import { DesktopNotificationPermission } from "./DesktopNotificationPermission";
import { matchesNotificationCategory, notificationCategories, notificationTone } from "./presentation";
import {
  fetchUserNotificationsAction,
  fetchNotificationPageAction,
  markNotificationReadAction,
  markNotificationsSeenAction,
  markAllNotificationsReadAction,
} from "@/modules/notifications/actions";

export type NotificationItem = {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  type: string;
  read: boolean;
  createdAt: Date | string;
};

export type DynamicAlert = {
  title: string;
  link: string;
};

function formatRelativeTime(dateInput: Date | string): string {
  const date = new Date(dateInput);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "Vừa xong";
  if (diffMin < 60) return `${diffMin} phút trước`;
  if (diffHour < 24) return `${diffHour} giờ trước`;
  if (diffDay < 7) return `${diffDay} ngày trước`;

  const d = String(date.getDate()).padStart(2, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const y = date.getFullYear();
  const hr = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${d}/${m}/${y} ${hr}:${min}`;
}

/**
 * Phát âm thanh chime tinh tế bằng Web Audio API để không bị lỗi thiếu file tĩnh
 */
function playNotificationChime() {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15); // A5

    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // Trình duyệt chặn autoplay hoặc không hỗ trợ Web Audio
  }
}

export function NotificationBell({ account }: { account: string }) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [category, setCategory] = useState("all");
  const [filteredItems, setFilteredItems] = useState<NotificationItem[]>([]);
  const [filterError, setFilterError] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [alerts, setAlerts] = useState<DynamicAlert[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [badgeCount, setBadgeCount] = useState(0);
  const seenVisit = useRef(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isWiggling, setIsWiggling] = useState(false);
  const [isPending, startTransition] = useTransition();

  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (category === "all" || !isOpen) return;
    let active = true;
    async function load() {
      try {
        const result = await fetchNotificationPageAction({ category: category === "unread" ? "all" : category, filter: category === "unread" ? "unread" : "all", limit: 30 });
        if (active && result.account === account) { setFilteredItems(result.notifications); setFilterError(false); }
      } catch { if (active) setFilterError(true); }
    }
    void load();
    return () => { active = false; };
  }, [account, category, isOpen, unreadCount]);
  const settingsRef = useRef({ sound: true, toast: true });

  // Cấu hình âm thanh và toast từ localStorage
  const [settings, setSettings] = useState<{ sound: boolean; toast: boolean }>(() => {
    if (typeof window === "undefined") return { sound: true, toast: true };
    return {
      sound: localStorage.getItem("notifications:sound") !== "0",
      toast: localStorage.getItem("notifications:toast") !== "0",
    };
  });

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      const request = ++generation;
      timer = setTimeout(async () => {
        try {
          const data = await fetchUserNotificationsAction(30);
          if (!active || request !== generation || data.account !== account) return;
          setNotifications(data.notifications);
          setUnreadCount(data.unreadCount);
          setBadgeCount(data.badgeCount);
          setAlerts(data.alerts);
          resumeAppBadge();
          syncAppBadge(account, data.badgeCount);
        } catch {
          // Leave the last confirmed state visible while disconnected.
        } finally {
          if (active && request === generation) setIsLoading(false);
        }
      }, 80);
    };
    const stop = subscribeNotificationChanges(account, refresh, () => {
      active = false;
      clearTimeout(timer);
      setNotifications([]);
      setAlerts([]);
      setUnreadCount(0);
      setBadgeCount(0);
    });
    const onVisible = () => { if (active && document.visibilityState === "visible") refresh(); };
    refresh();
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    navigator.serviceWorker?.addEventListener("controllerchange", onVisible);
    const interval = setInterval(onVisible, 60_000);
    return () => {
      active = false;
      stop();
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener("controllerchange", onVisible);
    };
  }, [account]);

  useEffect(() => {
    if (!isOpen) { seenVisit.current = false; return; }
    let active = true;
    let loading = false;
    async function markVisible() {
      if (seenVisit.current || loading || document.visibilityState !== "visible") return;
      loading = true;
      try {
        const data = await fetchUserNotificationsAction(30, true);
        if (!active || data.account !== account || document.visibilityState !== "visible") return;
        setNotifications(data.notifications);
        setIsLoading(false);
        seenVisit.current = true;
        let acknowledged = false;
        try {
          for (const token of data.seenTokens) {
            await markNotificationsSeenAction(token);
            acknowledged = true;
          }
        } finally {
          if (acknowledged) broadcastNotificationChange();
        }
      } catch {
        if (active) seenVisit.current = false;
      } finally { loading = false; }
    }
    void markVisible();
    document.addEventListener("visibilitychange", markVisible);
    return () => { active = false; document.removeEventListener("visibilitychange", markVisible); };
  }, [account, isOpen]);

  // 2. Lắng nghe Server-Sent Events (SSE) realtime
  useEffect(() => {
    let es: EventSource | null = null;
    const delivered = new Set<string>();
    let connected = true;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

    const connectSSE = () => {
      if (!connected) return;
      es = new EventSource("/api/notifications/stream");

      es.onopen = () => window.dispatchEvent(new Event("notifications:changed"));
      es.onmessage = (event) => {
        if (!connected || !event.data) return;
        try {
          const data = JSON.parse(event.data);
          if (data.type === "notification" && data.notification) {
            const notif = data.notification as NotificationItem;
            window.dispatchEvent(new Event("notifications:changed"));

            if (delivered.has(notif.id)) return;
            if (delivered.size >= 200) delivered.delete(delivered.values().next().value!);
            delivered.add(notif.id);

            // Rung lắc quả chuông
            setIsWiggling(true);
            setTimeout(() => setIsWiggling(false), 800);

            // Toast nổi
            if (settingsRef.current.toast) {
              toast[notificationTone(notif.type)](notif.title, {
                description: notif.body || undefined,
                action: notif.link
                  ? {
                      label: "Xem ngay",
                      onClick: async () => {
                        try { await markNotificationReadAction(notif.id, account); broadcastNotificationChange(); }
                        catch { toast.error("Không thể đánh dấu đã đọc."); }
                        const target = notificationDestination(notif.link);
                        if (target) router.push(target);
                      },
                    }
                  : undefined,
                duration: 5000,
              });
            }

            // Âm báo
            if (settingsRef.current.sound) {
              playNotificationChime();
            }
          }
        } catch (e) {
          console.error("Lỗi parse SSE notification:", e);
        }
      };

      es.onerror = () => {
        es?.close();
        reconnectTimeout = setTimeout(connectSSE, 4000);
      };
    };

    const stopSSE = () => {
      connected = false;
      es?.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
    const stop = subscribeNotificationChanges(account, () => {}, stopSSE);
    connectSSE();

    return () => {
      stop();
      stopSSE();
    };
  }, [account, router]);

  // Đóng popover khi click ra ngoài
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const toggleSetting = (key: "sound" | "toast") => {
    const newVal = !settings[key];
    const nextSettings = { ...settings, [key]: newVal };
    setSettings(nextSettings);
    localStorage.setItem(`notifications:${key}`, newVal ? "1" : "0");
  };

  const handleMarkAllAsRead = () => startTransition(async () => {
    try { await markAllNotificationsReadAction(account); broadcastNotificationChange(); }
    catch { toast.error("Không thể đánh dấu đã đọc. Vui lòng thử lại."); }
  });

  const handleItemClick = (item: NotificationItem) => {
    setIsOpen(false);
    startTransition(async () => {
      if (!item.read) {
        try { await markNotificationReadAction(item.id, account); broadcastNotificationChange(); }
        catch { toast.error("Không thể đánh dấu đã đọc."); }
      }
      const target = notificationDestination(item.link);
      if (target) router.push(target);
    });
  };

  const totalBadgeCount = badgeCount;
  const visibleItems = (category === "all" ? notifications : filteredItems).filter(n => category === "unread" ? !n.read : matchesNotificationCategory(n.type, category));

  return (
    <div className="relative" ref={containerRef}>
      <style>{`
        @keyframes notifWiggle {
          0%, 100% { transform: rotate(0deg); }
          15% { transform: rotate(12deg); }
          30% { transform: rotate(-12deg); }
          45% { transform: rotate(7deg); }
          60% { transform: rotate(-7deg); }
          75% { transform: rotate(3deg); }
          90% { transform: rotate(-3deg); }
        }
        .animate-notif-wiggle {
          animation: notifWiggle 0.8s ease-in-out;
        }
      `}</style>

      {/* Button Chuông thông báo */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`relative flex items-center justify-center h-9 w-9 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-brand-50/60 dark:hover:bg-brand-950/40 border border-zinc-200/80 dark:border-zinc-800 transition-all duration-200 cursor-pointer ${
          isWiggling ? "animate-notif-wiggle text-brand-600 bg-brand-50 dark:bg-brand-950/50" : ""
        }`}
        title="Thông báo hệ thống"
        aria-label="Thông báo"
      >
        <Bell className="h-4.5 w-4.5" />
        {totalBadgeCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-rose-500 text-white px-1 text-[10px] font-bold   animate-in zoom-in-50">
            {totalBadgeCount > 99 ? "99+" : totalBadgeCount}
          </span>
        )}
      </button>

      {/* Dropdown Popover */}
      {isOpen && (
        <div onKeyDown={e => { if (e.key === "Escape") setIsOpen(false); }} className="absolute right-0 mt-2 w-[420px] max-w-[calc(100vw-2rem)] rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 shadow-2xl shadow-black/15 z-50 overflow-hidden flex flex-col max-h-[85vh] animate-in fade-in slide-in-from-top-2 duration-200">
          {/* Header Popover */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-base text-zinc-900 dark:text-zinc-100">
                Thông báo
              </span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-brand-50 px-2 py-1 text-[11px] font-medium text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                  {unreadCount} chưa đọc
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                disabled={isPending}
                className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:hover:text-brand-300 hover:underline flex items-center gap-1 transition cursor-pointer"
              >
                <CheckCheck className="h-3 w-3" />
                Đọc tất cả
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 px-4 py-3">
            <div className="flex flex-1 gap-1 rounded-lg bg-zinc-100 p-1 text-xs dark:bg-zinc-900">{[["all", "Tất cả"], ["unread", "Chưa đọc"]].map(([value, label]) => <button key={value} aria-pressed={category === value} onClick={() => setCategory(value)} className={`flex-1 rounded-md px-3 py-1.5 transition ${category === value ? "bg-white font-semibold text-brand-700 shadow-sm dark:bg-zinc-800 dark:text-brand-400" : "text-zinc-500"}`}>{label}</button>)}</div>
            <Link href="/settings/notifications" title="Tùy chọn thông báo" aria-label="Tùy chọn thông báo" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-100 hover:text-brand-600 dark:hover:bg-zinc-900"><Settings2 size={17} /></Link>
            <Link href="/notifications/archive" title="Thông báo lưu trữ" aria-label="Thông báo lưu trữ" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-100 hover:text-brand-600 dark:hover:bg-zinc-900"><Archive size={17} /></Link>
          </div>
          <div className="border-b border-zinc-100 px-4 pb-3 dark:border-zinc-800"><select aria-label="Lọc theo phân hệ" value={category === "unread" ? "all" : category} onChange={e => setCategory(e.target.value)} className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-600 outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">{notificationCategories.map(([value, label]) => <option key={value} value={value}>{value === "all" ? "Tất cả phân hệ" : label}</option>)}</select></div>
          {/* Danh sách cảnh báo động & Thông báo */}
          <div className="overflow-y-auto overscroll-contain flex-1 min-h-40 px-2 py-2 max-h-[48vh] [scrollbar-width:thin]">
            {isLoading ? (
              <div className="flex items-center justify-center py-10 text-zinc-400 text-xs gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
                <span>Đang tải thông báo...</span>
              </div>
            ) : alerts.length === 0 && notifications.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <div className="mx-auto w-10 h-10 rounded-full bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center text-zinc-400 mb-2">
                  <Bell className="h-5 w-5" />
                </div>
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Không có thông báo mới
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Bạn đã cập nhật mọi việc gần đây.
                </p>
              </div>
            ) : (
              <>
                {/* Dynamic Alerts */}
                {alerts.map((alert, idx) => (
                  <Link
                    key={`alert-${idx}`}
                    href={alert.link}
                    onClick={() => setIsOpen(false)}
                    className="flex items-start gap-2.5 p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 transition group"
                  >
                    <div className="mt-0.5 p-1 rounded-lg bg-amber-500 text-white shrink-0 ">
                      <AlertCircle className="h-3 w-3" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                          Nhắc nhở
                        </span>
                        <ExternalLink className="h-3 w-3 text-amber-500 opacity-0 group-hover:opacity-100 transition" />
                      </div>
                      <p className="text-xs font-medium leading-snug line-clamp-2">
                        {alert.title}
                      </p>
                    </div>
                  </Link>
                ))}

                {alerts.length > 0 && notifications.length > 0 && (
                  <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />
                )}

                {/* Notifications List */}
                {filterError && category !== "all" && <p role="alert" className="p-3 text-xs text-rose-600">Không tải được bộ lọc. Vui lòng mở lại chuông.</p>}
                {!filterError && visibleItems.length === 0 && <div className="py-10 text-center text-xs text-zinc-500"><CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-brand-400" />Không có thông báo trong bộ lọc này.</div>}
                {visibleItems.map((notif) => {
                  return (
                    <div
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleItemClick(notif); } }}
                      key={notif.id}
                      onClick={() => handleItemClick(notif)}
                      className={`flex items-start gap-3 px-3 py-3.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500 transition cursor-pointer group ${
                        !notif.read
                          ? "bg-brand-50/40 dark:bg-brand-950/20 hover:bg-brand-50 dark:hover:bg-brand-950/40"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                      }`}
                    >
                      {/* Read status dot / Icon */}
                      <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${notificationTone(notif.type) === "error" ? "bg-rose-50 text-rose-500 dark:bg-rose-950/40" : notificationTone(notif.type) === "warning" || notif.title.includes("Quá hạn") ? "bg-amber-50 text-amber-600 dark:bg-amber-950/40" : notificationTone(notif.type) === "success" ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40" : "bg-brand-50 text-brand-600 dark:bg-brand-950/40"}`}>
                        {notificationTone(notif.type) === "success" ? <CheckCircle2 size={17} /> : /STUCK|OVERDUE|DUE|RISK/.test(notif.type) || notif.title.includes("Quá hạn") ? <AlertCircle size={17} /> : <BriefcaseBusiness size={17} />}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <h4
                            className={`text-[13px] leading-5 line-clamp-2 ${
                              !notif.read
                                ? "font-semibold text-zinc-900 dark:text-zinc-100"
                                : "font-medium text-zinc-700 dark:text-zinc-300"
                            }`}
                          >
                            {notif.title}
                          </h4>
                        </div>

                        {notif.body && (
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2 leading-5">
                            {notif.body}
                          </p>
                        )}

                        <div className="flex items-center gap-1.5 mt-1 text-[10px] text-zinc-400">
                          <Clock className="h-2.5 w-2.5" />
                          <span>{formatRelativeTime(notif.createdAt)}</span>
                        </div>
                      </div>

                      {!notif.read && (
                        <div className="mt-2 shrink-0">
                          <span className="block h-1.5 w-1.5 rounded-full bg-brand-500" aria-label="Chưa đọc" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>

          {/* Footer Cấu hình cá nhân */}
          <Link href="/notifications" onClick={() => setIsOpen(false)} className="flex items-center justify-center gap-2 border-t border-zinc-100 px-4 py-3 text-xs font-semibold text-brand-600 hover:bg-brand-50/50 dark:border-zinc-800 dark:hover:bg-brand-950/30">Mở trung tâm thông báo <ArrowUpRight size={14} /></Link>
          <DesktopNotificationPermission />
          <div className="border-t border-zinc-100 dark:border-zinc-800 px-3 py-2 bg-zinc-50 dark:bg-zinc-900/60 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
            <button
              type="button"
              onClick={() => toggleSetting("sound")}
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition cursor-pointer"
            >
              {settings.sound ? (
                <Volume2 className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-zinc-400" />
              )}
              <span className={settings.sound ? "font-semibold text-zinc-800 dark:text-zinc-200" : ""}>
                Âm báo
              </span>
            </button>

            <button
              type="button"
              onClick={() => toggleSetting("toast")}
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition cursor-pointer"
            >
              {settings.toast ? (
                <Eye className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 text-zinc-400" />
              )}
              <span className={settings.toast ? "font-semibold text-zinc-800 dark:text-zinc-200" : ""}>
                Toast nổi
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
