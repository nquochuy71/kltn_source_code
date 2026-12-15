"use client";

import { useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { DateField, MonthField } from "@/components/ui/date-field";
import { ADHOC_LABELS, SOURCE_LABELS } from "../kpi-calculator";
import type { DashboardFilters } from "../filters";
import type { ManagerDashboard } from "../service";
import { Disclosure } from "./report-ui";

const control = "h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-sm text-zinc-800 focus-visible:outline-2 focus-visible:outline-brand-500";
const label = "grid min-w-0 gap-1.5 text-xs font-semibold text-zinc-600";
const filterColumns = {
  month: "lg:grid-cols-[10rem_9rem_minmax(0,1fr)_auto]",
  due: "lg:grid-cols-[10rem_9rem_9rem_minmax(0,1fr)_auto]",
  open: "lg:grid-cols-[10rem_minmax(0,1fr)_auto]",
};

export function FilterBar({ filters, options }: Pick<ManagerDashboard, "filters" | "options">) {
  const [mode, setMode] = useState(filters.mode);
  const [source, setSource] = useState(filters.source ?? "");
  const [category, setCategory] = useState(filters.categoryId ?? "");
  const showAdhoc = source === "adhoc" || category === "adhoc";
  const applied = [
    filters.source && SOURCE_LABELS[filters.source],
    filters.categoryId === "adhoc" ? SOURCE_LABELS.adhoc : options.categories.find(item => item.id === filters.categoryId)?.name,
    filters.adhoc && ADHOC_LABELS[filters.adhoc],
    options.departments.find(item => item.id === filters.departmentId)?.name,
    options.people.find(item => item.id === filters.workerId)?.name,
    options.customers.find(item => item.id === filters.customerId)?.name,
    filters.perspective === "supervisor" && "Theo người phụ trách",
    filters.includeIdle && "Gồm nhân sự chưa có việc",
  ].filter(Boolean);
  return (
    <form method="get" action="/work/manager" className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4">
      <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-2 ${filterColumns[mode]}`}>
        <label className={`${label} ${mode === "month" ? "" : "col-span-2 lg:col-span-1"}`}>Thời gian
          <select className={control} name="mode" value={mode} onChange={e => setMode(e.target.value as DashboardFilters["mode"])}>
            <option value="month">Kỳ làm việc</option><option value="due">Khoảng ngày hạn</option><option value="open">Tất cả kỳ đang mở</option>
          </select>
        </label>
        {mode === "month" && <label className={label} htmlFor="manager-period">Kỳ xem
          <MonthField id="manager-period" name="period" defaultValue={filters.period} className="w-full" required />
        </label>}
        {mode === "due" && <>
          <label className={label} htmlFor="manager-from">Hạn từ ngày<DateField id="manager-from" name="from" defaultValue={filters.from} className="w-full" required strictInput /></label>
          <label className={label} htmlFor="manager-to">Hạn đến ngày<DateField id="manager-to" name="to" defaultValue={filters.to} className="w-full" required strictInput /></label>
        </>}
        <label className={label}><span className="sr-only lg:not-sr-only">Tìm công việc hoặc khách hàng</span>
          <span className="relative block"><Search aria-hidden className="absolute left-2.5 top-2.5 size-4 text-zinc-500" />
            <input name="q" maxLength={200} defaultValue={filters.q} placeholder="Tìm công việc, khách hàng" className={control + " pl-8 lg:placeholder:text-transparent"} />
          </span>
        </label>
        <button className="h-9 rounded-lg bg-brand-600 px-3.5 text-sm font-semibold text-white hover:bg-brand-700">Áp dụng</button>
      </div>
      <Disclosure title="Bộ lọc khác">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label}>Nguồn công việc
          <select className={control} name="source" value={source} onChange={e => setSource(e.target.value)}>
            <option value="">Tất cả nguồn</option>
            {Object.entries(SOURCE_LABELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className={label}>Danh mục
          <select className={control} name="categoryId" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="">Tất cả danh mục</option><option value="adhoc">{SOURCE_LABELS.adhoc}</option>
            {options.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {showAdhoc && <label className={label}>Nhóm giao tay
          <select className={control} name="adhoc" defaultValue={filters.adhoc ?? ""}>
            <option value="">Tất cả nhóm</option>{Object.entries(ADHOC_LABELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>}
        {options.departments.length > 0 && <label className={label}>Phòng ban
          <select className={control} name="departmentId" defaultValue={filters.departmentId ?? ""}>
            <option value="">Tất cả phòng ban</option>{options.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <label className={label}>Nhân sự
          <select className={control} name="workerId" defaultValue={filters.workerId ?? ""}>
            <option value="">Tất cả nhân sự</option>{options.people.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={label}>Khách hàng
          <select className={control} name="customerId" defaultValue={filters.customerId ?? ""}>
            <option value="">Tất cả khách hàng</option>{options.customers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={label}>Góc nhìn
          <select className={control} name="perspective" defaultValue={filters.perspective}>
            <option value="worker">Người thực hiện</option><option value="supervisor">Người phụ trách / Duyệt</option>
          </select>
        </label>
        </div>
        <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-700">
          <input type="checkbox" name="includeIdle" value="1" defaultChecked={Boolean(filters.includeIdle)} className="size-4 accent-brand-600" />
          Hiện nhân sự chưa có việc
        </label>
        <Link href="/work/manager" className="ml-4 text-sm font-semibold text-brand-700 hover:underline">Đặt lại</Link>
      </Disclosure>
      {(applied.length > 0 || filters.q || filters.mode !== "month") && <div className="flex flex-wrap items-center gap-2 text-xs">
        {[...new Set(applied)].map(value => <span key={String(value)} className="rounded-full bg-brand-50 px-2.5 py-1 text-brand-700">{value}</span>)}
        <Link href="/work/manager" className="px-1 py-1 font-semibold text-brand-700 hover:underline">Xóa bộ lọc</Link>
      </div>}
    </form>
  );
}
