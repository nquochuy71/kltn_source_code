"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

export function NumberedPagination({ page, totalPages, onChange, disabled }: {
  page: number; totalPages: number; onChange: (page: number) => void; disabled?: boolean;
}) {
  const visible = totalPages <= 7 ? Array.from({ length: totalPages }, (_, index) => index + 1)
    : [...new Set([1, totalPages, page - 1, page, page + 1, ...(page <= 2 ? [2, 3] : []), ...(page >= totalPages - 1 ? [totalPages - 2] : [])])]
      .filter((value) => value >= 1 && value <= totalPages).sort((a, b) => a - b);
  const items = visible.flatMap<number | "ellipsis">((value, index) => {
    const previous = visible[index - 1];
    return index === 0 || value === previous + 1 ? [value] : [value === previous + 2 ? previous + 1 : "ellipsis", value];
  });
  const button = "inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed";
  const arrow = `${button} text-zinc-500 hover:bg-brand-50 hover:text-brand-600 disabled:opacity-30 dark:hover:bg-brand-950/40`;
  return <nav aria-label="Phân trang bảng dữ liệu" className="flex items-center justify-center gap-1">
    <button type="button" title="Trang trước" aria-label="Trang trước" className={arrow} disabled={disabled || page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft className="h-3.5 w-3.5" /></button>
    {items.map((value, index) => value === "ellipsis" ? <span key={`ellipsis-${index}`} aria-hidden="true" className="inline-flex h-7 w-7 items-center justify-center text-xs text-zinc-400">…</span> : <button type="button" key={value} aria-label={`Trang ${value}`} aria-current={value === page ? "page" : undefined} disabled={disabled} onClick={() => onChange(value)} className={`${button} ${value === page ? "bg-brand-500 text-white" : "text-zinc-700 hover:bg-brand-50 dark:text-zinc-300 dark:hover:bg-brand-950/40"}`}>{value}</button>)}
    <button type="button" title="Trang sau" aria-label="Trang sau" className={arrow} disabled={disabled || page >= totalPages} onClick={() => onChange(page + 1)}><ChevronRight className="h-3.5 w-3.5" /></button>
  </nav>;
}
