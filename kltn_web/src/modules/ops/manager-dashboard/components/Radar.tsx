"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight, CircleAlert, ListTodo, Plus } from "lucide-react";
import { generateDashboardTasks } from "../actions";
import type { DashboardFilters } from "../filters";
import type { RadarGroup, RadarItem } from "../omission-detector";

const groupLabels: Record<RadarGroup, string> = {
  missing: "Thiếu việc quy trình",
  staffing: "Phân công và lịch nghỉ",
  stale: "Việc chưa xử lý",
  workflow: "Duyệt, vướng mắc và bàn giao",
  batch: "Giao việc đồng loạt",
};

export function Radar({ items, filters }: { items: RadarItem[]; filters: DashboardFilters }) {
  const router = useRouter();
  const [selected, setSelected] = useState<RadarGroup | null>(null);
  const [page, setPage] = useState(1);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirmBulk, setConfirmBulk] = useState(false);
  const groups = (Object.keys(groupLabels) as RadarGroup[]).map(key => ({
    key, label: groupLabels[key], items: items.filter(item => item.group === key),
  })).filter(group => group.items.length > 0);
  const urgentGroup = items.find(item => item.urgent)?.group;
  const current = groups.find(group => group.key === selected) ?? groups.find(group => group.key === urgentGroup) ?? groups[0];
  const active = current?.key;
  const visible = current?.items ?? [];
  const actionable = items.filter(item => item.serviceId).length;
  const showBulk = active === "missing" && actionable > 1;
  const pageSize = 10;
  const lastPage = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, lastPage);

  function generate(serviceId?: string) {
    setConfirmBulk(false);
    setErrors([]);
    setMessage(null);
    startTransition(async () => {
      const result = await generateDashboardTasks(filters, serviceId);
      if (!result.ok) {
        setErrors([result.error]);
        router.refresh();
        return;
      }
      const count = result.results.reduce((sum, item) => sum + item.count, 0);
      if (count) setMessage(`Đã sinh ${count} đầu việc cho ${result.results.filter(item => item.count > 0).length} dịch vụ.`);
      setErrors(result.results.flatMap(item => item.error ? [item.name + " · " + item.error] : []));
      router.refresh();
    });
  }

  return <>
    {(groups.length > 1 || showBulk) && <div className="mb-4 flex flex-wrap items-center justify-end gap-3">
      {groups.length > 1 && <div className="mr-auto flex flex-wrap gap-2" aria-label="Nhóm cảnh báo">
        {groups.map(({ key, label, items: groupItems }) =>
          <button key={key} type="button" aria-pressed={active === key} onClick={() => { setSelected(key); setPage(1); setConfirmBulk(false); }}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${active === key ? "border-brand-200 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"}`}>
            {label} <span className="ml-1 tabular-nums">{groupItems.length}</span>
          </button>,
        )}
      </div>}
      {showBulk && <button disabled={pending} onClick={() => setConfirmBulk(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50">
        <Plus aria-hidden className="size-4" /> Sinh bù tất cả ({actionable})
      </button>}
    </div>}
    {confirmBulk && <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">
      Sinh việc cho {actionable} dịch vụ đủ điều kiện trong bộ lọc hiện tại?
      <button type="button" className="font-semibold underline" onClick={() => generate()}>Xác nhận sinh việc</button>
      <button type="button" className="font-semibold" onClick={() => setConfirmBulk(false)}>Hủy</button>
    </div>}
    <div aria-live="polite" className="text-sm">
      {pending && <p className="mb-3 text-zinc-600">Đang sinh việc…</p>}
      {message && <p className="mb-3 text-emerald-700">{message}</p>}
      {!!errors.length && <ul className="mb-3 space-y-1 text-red-700">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
    </div>
    {visible.length === 0 && <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">Không có mục cần theo dõi trong bộ lọc này.</p>}
    {filters.mode !== "month" && <p className="mb-2 text-xs text-zinc-600">Chọn một kỳ làm việc để rà soát dịch vụ chưa sinh việc theo quy trình.</p>}
    <ul className="divide-y divide-zinc-100">
      {visible.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(item => <li key={item.id} className="flex flex-wrap items-start gap-3 px-1 py-3">
        {item.urgent ? <CircleAlert aria-hidden className="mt-0.5 size-4 text-amber-600" /> : <ListTodo aria-hidden className="mt-0.5 size-4 text-zinc-500" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-zinc-900">{item.title}</p>
          <p className="mt-0.5 text-sm text-zinc-600">{item.detail}</p>
          {item.tasks && <details className="mt-1 text-xs text-brand-700">
            <summary className="cursor-pointer font-semibold">Xem công việc</summary>
            <ul className="mt-1 space-y-1">{item.tasks.map(task => <li key={task.id}><Link href={`/tasks/${task.id}`} className="underline">{task.title}</Link></li>)}</ul>
          </details>}
        </div>
        {item.serviceId ? <button type="button" disabled={pending} onClick={() => generate(item.serviceId)}
          className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50">Sinh việc ngay</button>
          : (item.taskId || item.customerId) && <Link href={item.taskId ? `/tasks/${item.taskId}` : `/customers/${item.customerId}`}
            className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">Chi tiết <ArrowUpRight aria-hidden className="size-3.5" /></Link>}
      </li>)}
    </ul>
    {lastPage > 1 && <div className="mt-3 flex items-center justify-end gap-3 text-sm tabular-nums">
      <button onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1} className="text-brand-700 disabled:text-zinc-400">Trước</button>
      <span>{currentPage} / {lastPage}</span>
      <button onClick={() => setPage(currentPage + 1)} disabled={currentPage === lastPage} className="text-brand-700 disabled:text-zinc-400">Sau</button>
    </div>}
  </>;
}
