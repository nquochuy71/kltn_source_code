"use client";
import { useState } from "react";
import { Lock } from "lucide-react";
import { toast } from "sonner";
import { updateNotificationPreferencesAction } from "@/modules/notifications/preferences-actions";
import type { getNotificationPreferences } from "@/modules/notifications/preferences";
const labels = { tasks: "Công việc & Thuế", crm: "Khách hàng & Hợp đồng", finance: "Tài chính & Hóa đơn", hr: "Nhân sự & Nghỉ phép", system: "Hệ thống & Trò chuyện" };
export function NotificationPreferences({ initial }: { initial: Awaited<ReturnType<typeof getNotificationPreferences>> }) {
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function update(category: typeof rows[number]["category"], channel: "webPush" | "mobilePush", value: boolean) {
    const previous = rows;
    setBusy(true);
    setRows(prev => prev.map(row => row.category === category ? { ...row, [channel]: value } : row));
    try { setRows(await updateNotificationPreferencesAction({ category, [channel]: value })); toast.success("Đã lưu tùy chọn thông báo"); }
    catch { setRows(previous); toast.error("Không thể lưu. Vui lòng thử lại."); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6"><h1 className="text-2xl font-semibold">Tùy chọn thông báo</h1><p className="text-sm text-zinc-500">Chuông trong hệ thống luôn ghi nhận sự kiện. Bạn có thể chọn riêng từng kênh push theo phân hệ. Thiết bị vẫn cần được cấp quyền nhận thông báo.</p><div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800"><table className="w-full text-left text-sm"><thead className="bg-zinc-50 dark:bg-zinc-900"><tr><th className="p-4">Phân hệ</th><th className="p-4">Trong hệ thống</th><th className="p-4">Máy tính</th><th className="p-4">Điện thoại</th></tr></thead><tbody>{rows.map(row => <tr key={row.category} className="border-t border-zinc-200 dark:border-zinc-800"><th className="p-4 font-medium">{labels[row.category]}</th><td className="p-4"><span className="flex items-center gap-1 text-zinc-500"><Lock size={14} />Luôn bật</span></td>{(["webPush", "mobilePush"] as const).map(channel => <td key={channel} className="p-4"><input type="checkbox" role="switch" aria-label={`${labels[row.category]} — ${channel === "webPush" ? "Máy tính" : "Điện thoại"}`} checked={row[channel]} disabled={busy} onChange={e => void update(row.category, channel, e.target.checked)} className="h-5 w-5 accent-brand-500 focus:ring-2 focus:ring-brand-500 disabled:opacity-50" /></td>)}</tr>)}</tbody></table></div><p className="text-xs text-zinc-500">Email chưa được tích hợp trong luồng thông báo này.</p><div aria-live="polite" className="text-sm text-zinc-500">{busy ? "Đang lưu…" : "Thay đổi được lưu tự động."}</div></main>;
}
