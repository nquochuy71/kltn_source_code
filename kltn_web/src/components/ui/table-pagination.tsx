"use client";

import { NumberedPagination } from "@/components/ui/numbered-pagination";
import { PAGE_SIZES, pageCount } from "@/lib/pagination";
import { cn } from "@/lib/utils";

export function TablePagination({ page, total, pageSize, onPageChange, onPageSizeChange, disabled = false, className }: {
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  disabled?: boolean;
  className?: string;
}) {
  const totalPages = pageCount(total, pageSize);
  const currentPage = Math.max(1, Math.min(page, totalPages));
  const sizes = [...new Set<number>([...PAGE_SIZES, pageSize])].sort((a, b) => a - b);

  return (
    <div className={cn("grid items-center gap-3 border-t border-zinc-100 px-4 py-3 sm:grid-cols-[1fr_auto_1fr] dark:border-zinc-800", className)}>
      <span className="text-center text-xs text-zinc-500 sm:text-left">Tổng cộng {total} bản ghi</span>
      <NumberedPagination page={currentPage} totalPages={totalPages} disabled={disabled} onChange={onPageChange} />
      <label className="flex items-center justify-center gap-2 text-xs text-zinc-500 sm:justify-end">
        Số dòng
        <select aria-label="Số dòng mỗi trang" value={pageSize} disabled={disabled}
          onChange={event => onPageSizeChange(Number(event.target.value))}
          className="h-8 rounded-md border border-zinc-200 bg-transparent px-2 text-xs dark:border-zinc-800">
          {sizes.map(size => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
    </div>
  );
}
