"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { registerPwaWorker } from "@/lib/pwa-registration";
export function useWebPush() {
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const available = window.isSecureContext && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
      try {
        const response = await fetch("/api/notifications/web-push/public-key");
        if (!response.ok) throw new Error("Không thể kiểm tra cấu hình.");
        const config = await response.json();
        if (active) { setSupported(available); setConfigured(Boolean(config.enabled)); if (available) setPermission(Notification.permission); }
      } catch { if (active) { setSupported(available); setConfigured(false); } }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, []);
  useEffect(() => {
    let active = true;
    if ("serviceWorker" in navigator) void navigator.serviceWorker.getRegistration().then(async registration => {
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) return;
      const response = await fetch("/api/notifications/web-push/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription.toJSON()) });
      const data = await response.json();
      if (active) setEnabled(Boolean(data.subscribed));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  async function toggle() {
    setBusy(true);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("Trình duyệt chưa hỗ trợ Web Push.");
      if (!enabled && configured !== true) throw new Error("Hệ thống chưa sẵn sàng gửi thông báo máy tính.");
      if (!enabled) {
        const result = await Notification.requestPermission();
        setPermission(result);
        if (result !== "granted") throw new Error(result === "denied" ? "Quyền thông báo đang bị chặn. Hãy mở Cài đặt trang web để cho phép." : "Bạn chưa cấp quyền thông báo.");
      }
      const config = await fetch("/api/notifications/web-push/public-key").then(r => r.json());
      if (!config.enabled && !enabled) throw new Error("Máy chủ chưa cấu hình Web Push.");
      const registration = await registerPwaWorker();
      await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (enabled && !existing) { setEnabled(false); return; }
      const key = config.publicKey.replace(/-/g, "+").replace(/_/g, "/");
      const subscription = existing ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key), c => c.charCodeAt(0)) });
      const disable = enabled;
      const response = await fetch(`/api/notifications/web-push/${disable ? "unsubscribe" : "subscribe"}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription.toJSON()) });
      if (!response.ok) throw new Error("Không thể lưu đăng ký Web Push.");
      if (disable) await subscription.unsubscribe();
      setEnabled(!disable);
      toast.success(disable ? "Đã tắt thông báo máy tính" : "Đã bật thông báo máy tính");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Không thể bật thông báo."); }
    finally { setBusy(false); }
  }
  return { busy, enabled, toggle, permission, configured, supported };
}
