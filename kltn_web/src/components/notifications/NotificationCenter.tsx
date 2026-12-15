"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, Loader2, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { broadcastNotificationChange, notificationDestination, subscribeNotificationChanges } from "@/lib/pwa-badge";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { clearReadNotificationsAction, deleteNotificationAction, fetchNotificationPageAction, markAllNotificationsReadAction, markNotificationReadAction, markNotificationsSeenAction } from "@/modules/notifications/actions";
import type { NotificationItem } from "./NotificationBell";
import { notificationCategories } from "./presentation";

export function NotificationCenter({ account }: { account: string }) {
  const confirm = useConfirm();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [category, setCategory] = useState("all");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [days, setDays] = useState("all");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unread, setUnread] = useState(0);
  const generation = useRef(0);
  const checked = useRef(false);
  const loggedOut = useRef(false);
  const load = useCallback(async (next?: string) => {
    if (loggedOut.current) return;
    const token = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const since = days === "all" ? undefined : days === "today"
        ? new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()) + "T00:00:00+07:00")
        : new Date(Date.now() - Number(days) * 86400000);
      const capture = !checked.current && document.visibilityState === "visible" &&
        new URLSearchParams(window.location.search).get("notificationClick") !== "1";
      const result = await fetchNotificationPageAction({ category, filter, search, since, cursor: next, limit: 30 }, capture);
      if (token !== generation.current || result.account !== account) return;
      setItems(prev => next ? [...prev, ...result.notifications.filter(n => !prev.some(p => p.id === n.id))] : result.notifications);
      setCursor(result.pagination.nextCursor);
      setUnread(result.unreadCount);
      if (capture && document.visibilityState === "visible") {
        checked.current = true;
        let acknowledged = false;
        try {
          for (const snapshot of result.seenTokens) {
            await markNotificationsSeenAction(snapshot);
            acknowledged = true;
          }
        } catch { checked.current = false; }
        finally { if (acknowledged) broadcastNotificationChange(); }
      }
    } catch {
      if (token === generation.current) setError("Không tải được thông báo. Vui lòng thử lại.");
    } finally {
      if (token === generation.current) setLoading(false);
    }
  }, [account, category, filter, search, days]);
  useEffect(() => {
    generation.current++;
    const timer = setTimeout(() => void load(), 300);
    return () => { clearTimeout(timer); };
  }, [load]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const stop = subscribeNotificationChanges(account, refresh, () => {
      loggedOut.current = true;
      generation.current++;
      setItems([]);
      setUnread(0);
      setLoading(false);
    });
    document.addEventListener("visibilitychange", refresh);
    const invalidate = () => { generation.current++; };
    return () => { stop(); invalidate(); document.removeEventListener("visibilitychange", refresh); };
  }, [account, load]);
  const changed = broadcastNotificationChange;
  async function markAll() {
    setBusy(true);
    const previous = items;
    const previousUnread = unread;
    setItems(prev => filter === "unread" ? [] : prev.map(n => ({ ...n, read: true })));
    setUnread(0);
    try { await markAllNotificationsReadAction(account); changed(); }
    catch { setItems(previous); setUnread(previousUnread); toast.error("Không thể đánh dấu đã đọc."); }
    finally { setBusy(false); }
  }
  async function remove(id?: string) {
    if (!await confirm({ title: id ? "Xóa thông báo này?" : "Xóa tất cả thông báo đã đọc?", description: "Thao tác chỉ xóa thông báo trong tài khoản của bạn.", variant: "danger" })) return;
    setBusy(true);
    try { if (id) await deleteNotificationAction(id, account); else await clearReadNotificationsAction(account); changed(); }
    catch { toast.error("Không thể xóa thông báo."); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">Thông báo</h1><p className="text-sm text-zinc-500">{unread} thông báo chưa đọc</p></div>
      <div className="flex gap-3 text-sm"><button disabled={busy || !unread} onClick={markAll} className="flex items-center gap-2 text-brand-600 disabled:opacity-50"><CheckCheck size={16} />Đọc tất cả</button><button disabled={busy} onClick={() => void remove()} className="flex items-center gap-2 text-zinc-500"><Trash2 size={16} />Xóa đã đọc</button></div></div>
    <div className="flex flex-wrap gap-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
      <label className="flex min-w-48 flex-1 items-center gap-2"><Search size={16} /><input aria-label="Tìm thông báo" value={search} onChange={e => setSearch(e.target.value)} placeholder="Tìm tiêu đề, nội dung…" className="w-full bg-transparent text-sm outline-none focus:ring-2 focus:ring-brand-500" /></label>
      <select aria-label="Phân hệ" value={category} onChange={e => setCategory(e.target.value)} className="rounded-lg bg-white p-2 text-sm dark:bg-zinc-900">{notificationCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <select aria-label="Trạng thái đọc" value={filter} onChange={e => setFilter(e.target.value)} className="rounded-lg bg-white p-2 text-sm dark:bg-zinc-900"><option value="all">Mọi trạng thái</option><option value="unread">Chưa đọc</option></select>
      <select aria-label="Khoảng thời gian" value={days} onChange={e => setDays(e.target.value)} className="rounded-lg bg-white p-2 text-sm dark:bg-zinc-900"><option value="all">Mọi thời điểm</option><option value="today">Hôm nay</option><option value="7">7 ngày qua</option><option value="30">30 ngày qua</option></select>
    </div>
    {error && <div role="alert" className="text-sm text-rose-600">{error} <button onClick={() => void load()} className="underline">Thử lại</button></div>}
    <div aria-busy={loading} className="space-y-2">{items.map(item => <article key={item.id} className={`flex gap-3 rounded-xl border p-4 ${item.read ? "border-zinc-200 dark:border-zinc-800" : "border-brand-200 bg-brand-50/40 dark:bg-brand-950/20"}`}>
      <Bell size={18} className={item.read ? "mt-1 shrink-0 text-zinc-400" : "mt-1 shrink-0 text-brand-500"} />
      <div className="min-w-0 flex-1"><button className="text-left text-sm font-semibold hover:text-brand-600" onClick={async () => { try { await markNotificationReadAction(item.id, account); changed(); const target = notificationDestination(item.link); if (target) window.location.assign(target); } catch { toast.error("Không thể mở thông báo."); } }}>{!item.read && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-brand-500" />}{item.title}</button><p className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-500">{item.body}</p><time className="mt-2 block text-xs text-zinc-400">{new Date(item.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</time></div>
      <button disabled={busy} aria-label={`Xóa ${item.title}`} onClick={() => void remove(item.id)} className="self-start rounded-lg p-2 text-zinc-400 hover:text-rose-600"><Trash2 size={16} /></button>
    </article>)}</div>
    {!loading && !error && !items.length && <div className="py-16 text-center text-zinc-500"><Bell className="mx-auto mb-3 h-10 w-10 text-brand-400" /><p>Bạn đã cập nhật hết thông tin!</p><p className="text-sm">Không có thông báo phù hợp bộ lọc.</p></div>}
    {loading && <div role="status" className="flex justify-center gap-2 py-4 text-sm"><Loader2 className="animate-spin" size={18} />Đang tải thông báo…</div>}
    {cursor && !loading && <button onClick={() => void load(cursor)} className="mx-auto block rounded-lg border border-brand-200 px-4 py-2 text-sm text-brand-600">Tải thêm thông báo cũ hơn</button>}
  </main>;
}
