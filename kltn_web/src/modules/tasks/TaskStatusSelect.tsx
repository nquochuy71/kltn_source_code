"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import type { TaskStatus } from "@prisma/client";
import { TASK_STATUS_LABEL, TASK_STATUS_COLOR } from "@/lib/format";
import { cn } from "@/lib/utils";
import { updateTaskStatus } from "./actions";
import { getManualTaskStatusOptions } from "./state-machine";
import { TaskNoteModal } from "./TaskNoteModal";
import { toast } from "sonner";

export function TaskStatusSelect({
  taskId,
  value,
  taskType,
  onChanged,
  disabled = false,
  statusIsAutomatic = false,
  requiresReview = false,
}: {
  taskId: string;
  value: TaskStatus;
  taskType?: string | null;
  onChanged?: () => void | Promise<void>;
  disabled?: boolean;
  statusIsAutomatic?: boolean;
  requiresReview?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [modalType, setModalType] = useState<"WAITING_DOCS" | "STUCK" | null>(null);

  if (statusIsAutomatic) {
    return (
      <div
        title="Trạng thái tự động tổng hợp từ các bước con"
        className={cn(
          "inline-flex h-8 cursor-default select-none items-center gap-1.5 rounded-md border px-3 text-xs font-medium",
          TASK_STATUS_COLOR[value],
        )}
      >
        <Lock className="h-3 w-3 opacity-60 shrink-0" />
        <span>{TASK_STATUS_LABEL[value]}</span>
      </div>
    );
  }

  const options = getManualTaskStatusOptions(value, taskType, requiresReview);
  const isDisabled = disabled || pending || options.length === 1;

  function doUpdate(next: TaskStatus, note?: string) {
    startTransition(async () => {
      const res = await updateTaskStatus(taskId, next, note);
      if (res.ok) {
        toast.success(`Đã chuyển sang "${TASK_STATUS_LABEL[next]}"`);
        if (onChanged) await onChanged();
        else router.refresh();
      } else {
        toast.error(res.error || "Không thể cập nhật trạng thái");
      }
    });
  }

  function onChange(next: TaskStatus) {
    if (next === value) return;
    if (next === "WAITING_DOCS" || next === "STUCK") {
      setModalType(next);
      return;
    }
    doUpdate(next);
  }

  return (
    <>
      <select
        value={value}
        disabled={isDisabled}
        aria-label="Trạng thái công việc"
        onChange={(e) => onChange(e.target.value as TaskStatus)}
        className={cn(
          "h-8 rounded-md border px-3 text-xs font-medium transition-colors",
          TASK_STATUS_COLOR[value],
          isDisabled && "cursor-not-allowed opacity-60",
          pending && "opacity-50",
        )}
      >
        {options.map((s) => (
          <option key={s} value={s} className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-normal">
            {s === "DONE" && requiresReview ? "Chờ nộp QC" : TASK_STATUS_LABEL[s]}
          </option>
        ))}
      </select>

      {modalType && (
        <TaskNoteModal
          isOpen={true}
          type={modalType}
          pending={pending}
          onClose={() => setModalType(null)}
          onSubmit={(note) => {
            const next = modalType;
            setModalType(null);
            doUpdate(next, note);
          }}
        />
      )}
    </>
  );
}
