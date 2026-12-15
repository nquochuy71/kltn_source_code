"use client";

import { Filter, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { DateField, MonthField } from "@/components/ui/date-field";
import type { DashboardFilterValues, FilterControl } from "../table-capabilities";

export function DashboardFilterBar({ id, definitions, values, onChange, onApply, onReset, disabled, children }: {
  id: string; definitions: readonly FilterControl[]; values: DashboardFilterValues;
  onChange: (key: string, value: string) => void; onApply: () => void; onReset: () => void; disabled?: boolean;
  children?: ReactNode;
}) {
  if (!definitions.length && !children) return null;
  return <form aria-label="Bộ lọc dữ liệu" className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); onApply(); }}>
    {definitions.map((definition) => {
      const fieldId = `${id}-${definition.key}`;
      const value = String(values[definition.key] ?? "");
      const inputClass = "h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-800 focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200";
      return <div key={definition.key} className={definition.type === "text" ? "min-w-40 flex-1 space-y-1" : "w-44 space-y-1"}>
        <label htmlFor={fieldId} className="block text-xs font-medium text-zinc-500">{definition.label}</label>
        {definition.type === "date" ? <DateField id={fieldId} value={value} onChange={(next) => onChange(definition.key, next)} disabled={disabled} />
          : definition.type === "period" && !definition.options?.length ? <MonthField id={fieldId} value={value === "all_time" ? "" : value} onChange={(next) => onChange(definition.key, next || "all_time")} disabled={disabled} className="w-full" />
            : definition.type === "text" ? <input id={fieldId} type="search" maxLength={200} value={value} disabled={disabled} placeholder={definition.label} onChange={(event) => onChange(definition.key, event.target.value)} className={inputClass} />
              : <select id={fieldId} value={value} disabled={disabled} onChange={(event) => onChange(definition.key, event.target.value)} className={inputClass}>
                <option value="">{definition.type === "employee" ? "Tất cả nhân viên" : "Tất cả"}</option>{definition.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>}
      </div>;
    })}
    {children}
    <button type="submit" disabled={disabled} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"><Filter className="h-4 w-4" />Áp dụng</button>
    <button type="button" title="Đặt lại bộ lọc" aria-label="Đặt lại bộ lọc" disabled={disabled} onClick={onReset} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-800 dark:hover:bg-zinc-900"><RotateCcw className="h-4 w-4" /></button>
  </form>;
}
