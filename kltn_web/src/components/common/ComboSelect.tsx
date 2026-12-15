"use client";

import { useState } from "react";
import { Search, ChevronsUpDown, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ComboOption = { id: string; label: string };

export function ComboSelect({
  name,
  options,
  defaultValue = "",
  placeholder = "— Chọn —",
  searchPlaceholder = "Tìm…",
  emptyLabel = "— Bỏ chọn —",
  allowClear = true,
  onChange,
  className,
}: {
  name: string;
  options: ComboOption[];
  defaultValue?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  allowClear?: boolean;
  inline?: boolean;
  onChange?: (id: string) => void;
  className?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const selected = options.find((o) => o.id === value);
  const ql = q.trim().toLowerCase();
  const filtered = (ql ? options.filter((o) => o.label.toLowerCase().includes(ql)) : options).slice(0, 100);

  function pick(id: string) {
    setValue(id);
    setOpen(false);
    setQ("");
    onChange?.(id);
  }

  const triggerCls = cn(
    "flex h-11 w-full items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50",
    !selected && "text-zinc-400",
    className,
  );

  return (
    <div className="relative">
      <input type="hidden" name={name} value={value} />
      <button type="button" onClick={() => setOpen((o) => !o)} title={selected?.label ?? ""} className={triggerCls}>
        <span className="truncate">{selected?.label ?? placeholder}</span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-zinc-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 ">
            <div className="relative shrink-0 border-b border-zinc-100 dark:border-zinc-800 p-1.5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 w-full rounded-lg border border-zinc-200 dark:border-zinc-800 pl-7 pr-2 text-sm focus:outline-none dark:bg-zinc-900 dark:text-zinc-50"
              />
            </div>
            <ul className="max-h-60 overflow-y-auto py-1">
              {allowClear && (
                <li>
                  <button
                    type="button"
                    onClick={() => pick("")}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                  >
                    <X className="h-3.5 w-3.5" /> {emptyLabel}
                  </button>
                </li>
              )}
              {filtered.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => pick(o.id)}
                    title={o.label}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                  >
                    <Check className={cn("h-3.5 w-3.5 shrink-0", o.id === value ? "text-brand-600 dark:text-brand-400" : "opacity-0")} />
                    <span className="truncate">{o.label}</span>
                  </button>
                </li>
              ))}
              {filtered.length === 0 && (
                <li className="px-3 py-2 text-xs text-zinc-400">Không tìm thấy.</li>
              )}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
