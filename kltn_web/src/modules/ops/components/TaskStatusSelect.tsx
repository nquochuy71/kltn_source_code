"use client";

import { useTransition } from "react";
import { updateKanbanTaskStatusAction } from "../actions";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { filterManualTaskStatuses } from "@/modules/tasks/state-machine";

interface TaskStatusSelectProps {
  taskId: string;
  value: string;
  taskType?: string | null;
  onChanged?: () => void | Promise<void>;
  disabled?: boolean;
  className?: string;
  requiresReview?: boolean;
}

export const STATUS_CONFIG: Record<
  string,
  { label: string; bg: string; text: string; border: string }
> = {
  TODO: {
    label: "Chưa bắt đầu",
    bg: "bg-zinc-100 dark:bg-zinc-800/80",
    text: "text-zinc-700 dark:text-zinc-300",
    border: "border-zinc-200 dark:border-zinc-700",
  },
  IN_PROGRESS: {
    label: "Đang làm",
    bg: "bg-blue-50 dark:bg-blue-950/40",
    text: "text-blue-700 dark:text-blue-300",
    border: "border-blue-200 dark:border-blue-900/50",
  },
  WAITING_DOCS: {
    label: "Chờ tài liệu KH",
    bg: "bg-amber-50 dark:bg-amber-950/40",
    text: "text-amber-700 dark:text-amber-300",
    border: "border-amber-200 dark:border-amber-900/50",
  },
  REVIEW: {
    label: "Chờ duyệt",
    bg: "bg-purple-50 dark:bg-purple-950/40",
    text: "text-purple-700 dark:text-purple-300",
    border: "border-purple-200 dark:border-purple-900/50",
  },
  STUCK: {
    label: "Vướng mắc",
    bg: "bg-red-50 dark:bg-red-950/40",
    text: "text-red-700 dark:text-red-300",
    border: "border-red-200 dark:border-red-900/50",
  },
  DONE: {
    label: "Hoàn thành",
    bg: "bg-emerald-50 dark:bg-emerald-950/40",
    text: "text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-200 dark:border-emerald-900/50",
  },
  SUBMITTED: {
    label: "QC duyệt",
    bg: "bg-brand-50 dark:bg-brand-950/40",
    text: "text-brand-700 dark:text-brand-300",
    border: "border-brand-200 dark:border-brand-900/50",
  },
  DELIVERED: {
    label: "Đã bàn giao KH",
    bg: "bg-brand-50 dark:bg-brand-950/40",
    text: "text-brand-700 dark:text-brand-300",
    border: "border-brand-200 dark:border-brand-900/50",
  },
};

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  TODO: ["TODO", "IN_PROGRESS", "WAITING_DOCS", "STUCK"],
  IN_PROGRESS: ["IN_PROGRESS", "WAITING_DOCS", "STUCK", "DONE", "REVIEW"],
  WAITING_DOCS: ["WAITING_DOCS", "IN_PROGRESS", "STUCK"],
  STUCK: ["STUCK", "IN_PROGRESS"],
  REVIEW: ["REVIEW"],
  DONE: ["DONE"],
  SUBMITTED: ["SUBMITTED"],
  DELIVERED: ["DELIVERED"],
};

export function TaskStatusSelect({
  taskId,
  value,
  taskType,
  onChanged,
  disabled = false,
  className,
  requiresReview = false,
}: TaskStatusSelectProps) {
  const [isPending, startTransition] = useTransition();
  const cfg = STATUS_CONFIG[value] || STATUS_CONFIG.TODO;

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextStatus = e.target.value;
    if (nextStatus === value) return;

    startTransition(async () => {
      const res = await updateKanbanTaskStatusAction(taskId, nextStatus);
      if (res.success) {
        toast.success(`Đã đổi trạng thái sang: ${STATUS_CONFIG[nextStatus]?.label || nextStatus}`);
        await onChanged?.();
      } else {
        toast.error(res.error || "Không thể cập nhật trạng thái");
      }
    });
  };

  const allowedStatuses = ALLOWED_TRANSITIONS[value] || Object.keys(STATUS_CONFIG);
  const optionsToRender = filterManualTaskStatuses([...new Set([value, ...allowedStatuses])], value, taskType, requiresReview);

  return (
    <div className={cn("relative inline-block", className)}>
      <select
        value={value}
        disabled={disabled || isPending}
        onChange={handleChange}
        className={cn(
          "appearance-none rounded-lg px-2.5 py-1 text-xs font-semibold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-500/20 transition-colors pr-6",
          cfg.bg,
          cfg.text,
          cfg.border,
          (disabled || isPending) && "opacity-60 cursor-not-allowed"
        )}
      >
        {optionsToRender.map((key) => {
          const item = STATUS_CONFIG[key];
          if (!item) return null;
          return (
            <option key={key} value={key} className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">
              {key === "DONE" && requiresReview ? "Chờ nộp QC" : item.label}
            </option>
          );
        })}
      </select>
      <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] opacity-60">
        ▼
      </div>
    </div>
  );
}
