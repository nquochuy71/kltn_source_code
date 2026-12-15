"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, Lock, Plus, Power, Unlock } from "lucide-react";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { isoToVn } from "@/lib/date-vn";
import { formatDateTime } from "@/lib/format";
import { getTimekeepingSettings, toggleTimekeepingSettingStatus } from "../actions";

type ListResult = Awaited<ReturnType<typeof getTimekeepingSettings>>;
type SettingRow = ListResult["history"][number];
const detailHref = (id: string) => `/settings/timekeeping/${encodeURIComponent(id)}`;

export function TimekeepingSettingsList() {
  const router = useRouter(), confirm = useConfirm();
  const [result, setResult] = useState<ListResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const sending = useRef(false);
  const load = useCallback(async () => {
    try {
      const next = await getTimekeepingSettings();
      if (next.success) { setResult(next); setError(null); }
      else setError(next.error ?? "Không thể tải danh sách cấu hình.");
    } catch { setError("Không thể tải danh sách cấu hình."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    getTimekeepingSettings().then(next => {
      if (!active) return;
      if (next.success) setResult(next);
      else setError(next.error ?? "Không thể tải danh sách cấu hình.");
      setLoading(false);
    }).catch(() => { if (active) { setError("Không thể tải danh sách cấu hình."); setLoading(false); } });
    return () => { active = false; };
  }, []);
  const toggle = async (setting: SettingRow) => {
    if (sending.current || !setting.canToggle) return;
    sending.current = true;
    try {
      const accepted = await confirm({ title: setting.isActive ? "Khóa phiên bản cấu hình?" : "Kích hoạt phiên bản cấu hình?",
        description: `Phiên bản có hiệu lực từ ${isoToVn(setting.effectiveDate.toISOString().slice(0, 10))}.`, confirmLabel: setting.isActive ? "Khóa" : "Kích hoạt" });
      if (!accepted) return;
      setPendingId(setting.id);
      const changed = await toggleTimekeepingSettingStatus(setting.id, !setting.isActive, setting.updatedAt.toISOString());
      if (!changed.success) setError(changed.error);
      else await load();
    } catch { setError("Không thể thay đổi trạng thái cấu hình."); }
    finally { sending.current = false; setPendingId(null); }
  };
  return <div data-settings-full-width className="min-w-0 space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-xl font-bold text-zinc-900 dark:text-white"><Clock className="h-6 w-6 text-brand-500" />Cấu hình Chấm công</h1>
      <Link href="/settings/timekeeping/new" className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><Plus className="h-4 w-4" />Tạo mới</Link>
    </div>
    {error && <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-red-200 p-3 text-sm text-red-600"><span>{error}</span><button type="button" onClick={() => { void load(); }} className="font-semibold underline">Thử lại</button></div>}
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-left text-xs">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900"><tr>
            <th className="px-4 py-3">HIỆU LỰC TỪ</th><th className="px-4 py-3">GHI CHÚ</th><th className="px-4 py-3">ĐI MUỘN</th><th className="px-4 py-3">CÔNG CHUẨN</th><th className="px-4 py-3">TRẦN</th><th className="px-4 py-3">TRẠNG THÁI</th><th className="px-4 py-3">TẠO LÚC</th><th className="px-4 py-3 text-right">THAO TÁC</th>
          </tr></thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
            {result?.history.map(setting => <tr key={setting.id} onClick={event => {
              if (!(event.target as HTMLElement).closest("a, button") && !event.ctrlKey && !event.metaKey && !event.shiftKey) router.push(detailHref(setting.id));
            }} className={`cursor-pointer hover:bg-brand-50/60 focus-within:bg-brand-50/60 dark:hover:bg-brand-950/30 ${!setting.isActive ? "text-zinc-400" : "text-zinc-700 dark:text-zinc-300"}`}>
              <td className="whitespace-nowrap px-4 py-3"><Link href={detailHref(setting.id)} className="font-semibold text-brand-600 hover:underline">{isoToVn(setting.effectiveDate.toISOString().slice(0, 10))}</Link>
                {result.activeSetting?.id === setting.id && <span className="ml-2 rounded bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-300">Đang áp dụng</span>}</td>
              <td className="max-w-64 truncate px-4 py-3" title={setting.versionNote ?? undefined}>{setting.versionNote || "—"}</td>
              <td className="px-4 py-3 tabular-nums">{setting.lateThreshold}</td><td className="px-4 py-3 tabular-nums">{setting.standardDaysCount}</td><td className="px-4 py-3 tabular-nums">{setting.maxWorkHoursPerDay}h</td>
              <td className="px-4 py-3">{setting.isActive ? <span className="inline-flex items-center gap-1 text-brand-600"><Power className="h-3 w-3" />Active</span> : <span className="inline-flex items-center gap-1 text-zinc-400"><Lock className="h-3 w-3" />Đã khóa</span>}</td>
              <td className="whitespace-nowrap px-4 py-3 text-zinc-400">{formatDateTime(setting.createdAt.toISOString())}</td>
              <td className="px-4 py-3 text-right"><button type="button" disabled={!setting.canToggle || pendingId !== null} onClick={() => { void toggle(setting); }}
                title={!setting.canToggle ? "Phiên bản đã có hiệu lực, không được thay đổi trạng thái" : setting.isActive ? "Khóa phiên bản" : "Kích hoạt phiên bản"}
                aria-label={setting.isActive ? "Khóa phiên bản" : "Kích hoạt phiên bản"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-zinc-800">{setting.isActive ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}</button></td>
            </tr>)}
            {loading && <tr><td colSpan={8} className="p-8 text-center text-zinc-500">Đang tải cấu hình...</td></tr>}
            {!loading && !error && !result?.history.length && <tr><td colSpan={8} className="p-8 text-center text-zinc-500">Chưa có phiên bản cấu hình chấm công.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}
