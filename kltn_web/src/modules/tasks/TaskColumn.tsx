"use client";

import Link from "next/link";
import { useDroppable } from "@dnd-kit/core";
import { ChevronDown, Loader2 } from "lucide-react";
import { TASK_STATUS_LABEL, TASK_STATUS_COLOR } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TaskCard } from "./TaskCard";
import type { BoardTask } from "./TaskBoard";
import type { TaskStatus } from "@prisma/client";

export function TaskColumn({
  status,
  tasks,
  total,
  onOpen,
  fullWidth = false,
  draggable = true,
  onLoadMore,
  isLoadingMore = false,
  updatingTaskIds,
}: {
  status: TaskStatus;
  tasks: BoardTask[];
  total: number;
  onOpen: (id: string) => void;
  fullWidth?: boolean;
  draggable?: boolean;
  onLoadMore?: (status: TaskStatus) => void;
  isLoadingMore?: boolean;
  updatingTaskIds: string[];
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const hiddenCount = total - tasks.length;

  return (
    <div className={cn("flex h-full shrink-0 flex-col", fullWidth ? "w-full" : "w-[285px]")}>
      {/* Header cột */}
      <div className="mb-2 flex shrink-0 items-center justify-between px-1">
        <span
          className={cn(
            "inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-xs font-semibold ",
            TASK_STATUS_COLOR[status],
          )}
        >
          {TASK_STATUS_LABEL[status]}
          <span className="num rounded-md bg-white/80 dark:bg-black/40 px-1.5 py-0.2 text-[10px] font-bold">
            {total}
          </span>
        </span>
      </div>

      {/* Thân cột cuộn */}
      <div
        ref={setNodeRef}
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto rounded-lg border border-dashed p-2 transition-colors",
          isOver
            ? "border-brand-500 bg-brand-50/50 dark:bg-brand-950/20"
            : "border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/40",
        )}
      >
        {tasks.map((t) => (
          <TaskCard key={t.id} task={t} onOpen={onOpen} draggable={draggable} updating={updatingTaskIds.includes(t.id)} />
        ))}
        {tasks.length === 0 && (
          <p className="px-1 py-10 text-center text-xs text-zinc-400 dark:text-zinc-600">
            Kéo thả vào đây
          </p>
        )}
        {hiddenCount > 0 && (
          <div className="mt-1.5 flex shrink-0 flex-col gap-1">
            <button
              type="button"
              onClick={() => onLoadMore?.(status)}
              disabled={isLoadingMore}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-center text-xs font-semibold text-brand-600 dark:text-brand-400 hover:bg-brand-50/60 dark:hover:bg-brand-950/30 transition-all  disabled:opacity-50"
            >
              {isLoadingMore ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Đang tải thêm...</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Xem thêm ({hiddenCount > 25 ? "25 việc" : `${hiddenCount} việc`})</span>
                </>
              )}
            </button>
            <Link
              href={`/tasks?view=table&status=${status}`}
              className="text-center text-[11px] text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-300 py-0.5 transition-colors"
            >
              Mở dạng bảng ({total}) ↗
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
