"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock } from "lucide-react";
import { getTimekeepingSettingRecordAction, type TimekeepingSettingRecord } from "../actions";
import { TimekeepingSettingForm } from "./TimekeepingSettingForm";

export function TimekeepingSettingPage({ id }: { id?: string }) {
  const router = useRouter();
  const [record, setRecord] = useState<TimekeepingSettingRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    getTimekeepingSettingRecordAction(id).then(result => {
      if (!active) return;
      if (result.success) { setRecord(result.data); setError(null); }
      else setError(result.error);
    }).catch(() => { if (active) setError("Không thể tải cấu hình chấm công."); });
    return () => { active = false; };
  }, [id, reload]);
  if (error) return <div data-settings-full-width className="space-y-4">
    <Link href="/settings/timekeeping" className="text-sm text-brand-600 hover:underline">Danh sách cấu hình</Link>
    <p role="alert" className="text-sm text-red-600">{error}</p>
    <button type="button" onClick={() => setReload(value => value + 1)} className="text-sm font-semibold text-brand-600 hover:underline">Thử lại</button>
  </div>;
  if (!record) return <div data-settings-full-width className="flex h-64 items-center justify-center gap-2 text-sm text-zinc-500"><Clock className="h-5 w-5 animate-spin text-brand-500" />Đang tải cấu hình chấm công...</div>;
  return <TimekeepingSettingForm key={record.setting ? `${record.setting.id}:${record.setting.updatedAt.toISOString()}` : "new"}
    record={record} onSaved={setting => {
      if (!id) router.replace(`/settings/timekeeping/${encodeURIComponent(setting.id)}`);
      else setRecord(current => current ? { ...current, setting } : current);
    }} />;
}
