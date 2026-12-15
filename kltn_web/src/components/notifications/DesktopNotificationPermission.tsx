"use client";
import { BellRing, Monitor, Loader2 } from "lucide-react";
import { useWebPush } from "@/hooks/use-web-push";
export function DesktopNotificationPermission() {
  const push = useWebPush();
  const checking = push.configured === null;
  const blocked = push.permission === "denied";
  const active = push.enabled && push.permission === "granted";
  const description = checking ? "Đang kiểm tra trạng thái thông báo…" : push.supported === false ? "Trình duyệt hoặc kết nối hiện tại chưa hỗ trợ. Hãy dùng trình duyệt hỗ trợ trên HTTPS hoặc localhost." : blocked ? "Bạn đã chặn thông báo của trang này trong trình duyệt." : !push.configured ? "Hệ thống chưa sẵn sàng gửi thông báo máy tính. Vui lòng liên hệ quản trị viên để kích hoạt." : active ? "Máy tính này đã đăng ký nhận thông báo. Bạn có thể chọn phân hệ trong phần tùy chọn." : "Nhận thông báo trên máy tính khi có việc cần xử lý, kể cả khi bạn đang làm việc ở ứng dụng khác.";
  return <section className="m-3 rounded-xl border border-brand-200/60 bg-brand-50/50 p-4 dark:border-brand-900/40 dark:bg-brand-950/30" aria-label="Quyền thông báo máy tính">
    <div className="flex items-start gap-3"><div className="rounded-lg bg-white p-2 text-brand-600 shadow-sm dark:bg-zinc-900"><Monitor size={20} /></div><div className="min-w-0 flex-1"><h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Thông báo trên máy tính</h2><p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400" aria-live="polite">{description}</p></div></div>
    {blocked && <p className="mt-3 rounded-lg bg-white/70 p-3 text-xs leading-5 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">Bấm biểu tượng bên trái thanh địa chỉ → Cài đặt trang web → Thông báo → Cho phép. Sau đó quay lại trang để bật nhận thông báo. Nếu vẫn không hiện, kiểm tra thông báo của trình duyệt trong cài đặt Windows.</p>}
    {!blocked && <button disabled={checking || push.busy || !push.supported || (!push.configured && !active)} onClick={() => void push.toggle()} className={`mt-3 flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 ${active ? "border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300" : "bg-brand-500 text-white hover:bg-brand-600"}`}>{push.busy || checking ? <Loader2 size={15} className="animate-spin" /> : <BellRing size={15} />}{checking ? "Đang kiểm tra…" : push.busy ? "Đang cập nhật…" : active ? "Tắt nhận trên máy tính này" : "Cho phép thông báo máy tính"}</button>}
  </section>;
}
