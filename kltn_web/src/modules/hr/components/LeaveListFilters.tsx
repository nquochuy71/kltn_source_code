"use client";

import type { ReactNode } from "react";
import { RefreshCw, Search } from "lucide-react";

type StatusOption = { value: string; label: string; count?: number };
const select = "h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 sm:w-48 dark:border-zinc-700 dark:bg-zinc-950";

export function LeaveListFilters({ search, onSearchChange, searchPlaceholder, status, statuses, onStatusChange, department, onRefresh, loading, children }: {
  search: string; onSearchChange: (value: string) => void; searchPlaceholder: string;
  status: string; statuses: StatusOption[]; onStatusChange: (value: string) => void;
  department?: { value: string; options: { id: string; name: string }[]; onChange: (value: string) => void };
  onRefresh: () => void; loading: boolean; children?: ReactNode;
}) {
  return <div className="flex flex-wrap items-center gap-3 p-4">
    <div className="relative min-w-40 max-w-md flex-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" /><input type="search" value={search} maxLength={100} onChange={event => onSearchChange(event.target.value)} aria-label={searchPlaceholder} placeholder={`${searchPlaceholder}…`} className="h-10 w-full rounded-lg border border-zinc-200 bg-transparent pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-700" /></div>
    {department && <select aria-label="Lọc phòng ban" value={department.value} onChange={event => department.onChange(event.target.value)} className={select}><option value="">Tất cả phòng ban</option>{department.options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
    <select aria-label="Lọc trạng thái" value={status} onChange={event => onStatusChange(event.target.value)} className={select}>{statuses.map(item => <option key={item.value} value={item.value}>{item.label}{item.count === undefined ? "" : ` (${item.count})`}</option>)}</select>
    {children}
    <button type="button" onClick={onRefresh} disabled={loading} className="ml-auto inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"><RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Làm mới</button>
  </div>;
}
