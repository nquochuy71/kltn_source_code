"use client";

import { useState, useTransition } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { toggleChecklistItem, setChecklistDue, setAllChecklistItems } from "./actions";
import { toast } from "sonner";

export function ChecklistItem({
  id,
  title,
  done,
  dueAt,
  canEdit = true,
  customerId,
  onChanged,
}: {
  id: string;
  title: string;
  done: boolean;
  dueAt?: string | null;
  canEdit?: boolean;
  customerId?: string | null;
  onChanged?: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [prevDone, setPrevDone] = useState(done);
  const [checked, setChecked] = useState(done);
  if (prevDone !== done) {
    setPrevDone(done);
    setChecked(done);
  }

  const initialDue = dueAt ? dueAt.slice(0, 10) : "";
  const [prevDueAt, setPrevDueAt] = useState(dueAt);
  const [due, setDue] = useState(initialDue);
  if (prevDueAt !== dueAt) {
    setPrevDueAt(dueAt);
    setDue(initialDue);
  }

  const handleToggle = (next: boolean) => {
    setChecked(next);
    startTransition(async () => {
      const res = await toggleChecklistItem(id, next);
      if (res.ok) {
        toast.success(next ? "Đã hoàn thành mục" : "Đã bỏ đánh dấu mục");
        onChanged?.();
      } else {
        setChecked(!next);
        toast.error(res.error || "Không thể cập nhật mục");
      }
    });
  };

  const handleDueChange = (next: string) => {
    const prev = due;
    setDue(next);
    startTransition(async () => {
      const res = await setChecklistDue(id, next);
      if (res.ok) {
        toast.success(next ? "Đã đặt hạn mục" : "Đã bỏ hạn mục");
        onChanged?.();
      } else {
        setDue(prev);
        toast.error(res.error || "Không thể cập nhật hạn");
      }
    });
  };

  return (
    <label className="flex items-center gap-2.5 rounded-lg border border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-900/40 px-3 py-2 text-xs transition-colors hover:bg-zinc-100/60 dark:hover:bg-zinc-800/50">
      <input
        type="checkbox"
        checked={checked}
        disabled={pending || !canEdit}
        onChange={(e) => handleToggle(e.target.checked)}
        className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500 dark:border-zinc-700 dark:bg-zinc-800"
      />
      {customerId ? (
        <a
          href={`/customers/${customerId}`}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          className={`flex-1 hover:underline ${
            checked
              ? "text-zinc-400 line-through dark:text-zinc-500"
              : "font-medium text-brand-600 dark:text-brand-400"
          }`}
          title="Mở hồ sơ khách hàng (tab mới)"
        >
          {title} <ExternalLink className="mb-0.5 inline h-3 w-3 opacity-60" />
        </a>
      ) : (
        <span
          className={`flex-1 ${
            checked
              ? "text-zinc-400 line-through dark:text-zinc-500"
              : "text-zinc-700 dark:text-zinc-200"
          }`}
        >
          {title}
        </span>
      )}
      {canEdit ? (
        <input
          type="date"
          value={due}
          disabled={pending}
          onChange={(e) => handleDueChange(e.target.value)}
          className="h-7 w-32 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 text-[11px] text-zinc-700 dark:text-zinc-300 focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
      ) : (
        due && (
          <span className="shrink-0 rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-500">
            Hạn {due}
          </span>
        )
      )}
      {pending && <Loader2 className="h-3 w-3 animate-spin text-brand-500" />}
    </label>
  );
}

export function ChecklistBulkActions({
  taskId,
  onChanged,
}: {
  taskId: string;
  onChanged?: () => void;
}) {
  const [pending, startTransition] = useTransition();

  const handleSetAll = (done: boolean) => {
    startTransition(async () => {
      const res = await setAllChecklistItems(taskId, done);
      if (res.ok) {
        toast.success(done ? "Đã đánh dấu hoàn thành tất cả" : "Đã bỏ đánh dấu tất cả");
        onChanged?.();
      } else {
        toast.error(res.error || "Không thể cập nhật danh sách");
      }
    });
  };

  return (
    <span className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={pending}
        onClick={() => handleSetAll(true)}
        className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1 text-[11px] font-medium text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40 disabled:opacity-50"
      >
        Chọn tất cả
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => handleSetAll(false)}
        className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-50"
      >
        Bỏ chọn tất cả
      </button>
    </span>
  );
}
