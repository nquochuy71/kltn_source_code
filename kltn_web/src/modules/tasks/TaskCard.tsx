"use client";

import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { Calendar, Lock } from "lucide-react";
import { formatDate, daysUntil } from "@/lib/format";
import { cn } from "@/lib/utils";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "@/components/ui/hover-card";
import { TaskHoverContent } from "./TaskHoverContent";
import type { BoardTask } from "./TaskBoard";
import { getManualTaskStatusOptions } from "./state-machine";

const ASSIGNEE_PALETTE = [
  "bg-sky-500", "bg-indigo-500", "bg-violet-500", "bg-fuchsia-500",
  "bg-pink-500", "bg-teal-500", "bg-emerald-500", "bg-lime-600",
  "bg-cyan-600", "bg-blue-500", "bg-purple-500", "bg-rose-500",
];
function assigneeColor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return ASSIGNEE_PALETTE[Math.abs(h) % ASSIGNEE_PALETTE.length];
}

const DOT_COLOR: Record<string, string> = {
  STUCK: "bg-red-500",
  WAITING_DOCS: "bg-amber-400",
  REVIEW: "bg-purple-500",
  IN_PROGRESS: "bg-blue-500",
  DONE: "bg-green-500",
  SUBMITTED: "bg-emerald-500",
  DELIVERED: "bg-brand-500",
  TODO: "bg-zinc-300 dark:bg-zinc-700",
  LOCKED: "bg-zinc-300 dark:bg-zinc-700",
};

function heatOf(dd: number | null, isOpen: boolean) {
  if (!isOpen || dd == null) return { bar: "border-l-zinc-300 dark:border-l-zinc-700", chip: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400" };
  if (dd < 0) return { bar: "border-l-red-500", chip: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" };
  if (dd <= 2) return { bar: "border-l-orange-500", chip: "bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300" };
  if (dd <= 7) return { bar: "border-l-amber-400", chip: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300" };
  return { bar: "border-l-sky-400", chip: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300" };
}

export function TaskCard({
  task,
  onOpen,
  overlay = false,
  draggable = true,
  updating = false,
}: {
  task: BoardTask;
  onOpen?: (id: string) => void;
  overlay?: boolean;
  draggable?: boolean;
  updating?: boolean;
}) {
  const canDrag = draggable && !updating && !task.statusIsAutomatic &&
    getManualTaskStatusOptions(task.status, task.type, task.requiresReview).length > 1;
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    disabled: !canDrag,
  });

  const dd = daysUntil(task.dueAt);
  const isOpen = task.status !== "DONE" && task.status !== "SUBMITTED" && task.status !== "DELIVERED";
  const heat = heatOf(dd, isOpen);

  const tl = task.title.toLowerCase();
  const subParts: string[] = [];
  if (task.period && !tl.includes(task.period.toLowerCase())) subParts.push(`Kỳ ${task.period}`);

  const initial = (task.assigneeName?.trim().split(/\s+/).pop()?.[0] ?? "?").toUpperCase();

  const card = (
    <div
      ref={overlay ? undefined : setNodeRef}
      style={{ transform: overlay ? undefined : CSS.Translate.toString(transform) }}
      {...(overlay ? {} : attributes)}
      {...(overlay ? {} : listeners)}
      aria-busy={updating || undefined}
      onClick={() => onOpen?.(task.id)}
      className={cn(
        "rounded-lg border border-l-4 border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 text-left  transition-shadow",
        canDrag ? "touch-none cursor-grab active:cursor-grabbing" : "cursor-pointer",
        heat.bar,
        "hover:border-brand-400 ",
        isDragging && !overlay && "opacity-40",
        updating && "opacity-60",
        overlay && "rotate-2 ",
      )}
    >
        {task.parentTitle && (
          <div className="mb-1 flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 truncate" title={`Gói việc: ${task.parentTitle}`}>
            <span className="font-semibold text-brand-600 dark:text-brand-400 shrink-0">Gói:</span>
            <span className="truncate">{task.parentTitle}</span>
          </div>
        )}
        <div className="flex items-start justify-between gap-2">
          <div className="text-sm font-semibold leading-snug text-zinc-900 dark:text-zinc-100 line-clamp-2">
            {task.templateCode && (
              <span className="mr-1.5 inline-block rounded bg-zinc-100 dark:bg-zinc-800 px-1 py-0.5 text-[10px] font-mono font-bold text-zinc-600 dark:text-zinc-300">
                {task.templateCode}
              </span>
            )}
            {task.title}
          </div>
          {task.phases?.length ? (
            <span className="mt-0.5 flex shrink-0 items-center gap-1" title="Trạng thái các giai đoạn">
              {task.phases.map((p) => (
                <span
                  key={p.phase}
                  title={`GĐ${p.phase}: ${p.dot}`}
                  className={cn("h-2.5 w-2.5 rounded-full", DOT_COLOR[p.dot])}
                />
              ))}
            </span>
          ) : task.phase ? (
            <span className="mt-0.5 shrink-0 inline-block rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
              GĐ{task.phase}
            </span>
          ) : null}
          {task.statusIsAutomatic && (
            <span title="Trạng thái tự động theo các bước con" className="mt-0.5 shrink-0 text-zinc-400">
              <Lock className="h-3.5 w-3.5" aria-label="Trạng thái tự động" />
            </span>
          )}
        </div>

        {task.reopened && (
          <div className="mt-1 inline-block rounded bg-red-100 dark:bg-red-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 dark:text-red-300">
            ↩ Bị hoàn tác{task.period ? ` - Kỳ ${task.period}` : ""}
          </div>
        )}

        {subParts.length > 0 && (
          <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{subParts.join(" · ")}</div>
        )}

        {(task.fileCode || task.customerName) && (
          <div className="mt-1.5 truncate text-xs font-medium text-brand-600 dark:text-brand-400">
            {task.fileCode ? <span className="num font-bold mr-1">[{task.fileCode}]</span> : null}
            {task.customerName}
          </div>
        )}

        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
            {task.assigneeName ? (
              <span
                className={cn(
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white",
                  assigneeColor(task.assigneeName),
                )}
              >
                {initial}
              </span>
            ) : (
              <span className="h-4 w-4 shrink-0 rounded-full bg-zinc-200 dark:bg-zinc-700" />
            )}
            <span className="truncate">{task.assigneeName ?? "—"}</span>
          </span>

          {task.dueAt && (
            <span className={cn("inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px]", heat.chip)}>
              <Calendar className="h-3 w-3" />
              <span className="num">{formatDate(task.dueAt)}</span>
              {isOpen && dd != null && (
                <span className="num font-medium">{dd < 0 ? `· quá ${-dd}n` : dd === 0 ? "· hôm nay" : `· ${dd}n`}</span>
              )}
            </span>
          )}
        </div>
      </div>
  );

  if (overlay) return card;

  return (
    <HoverCard openDelay={250} closeDelay={80}>
      <HoverCardTrigger asChild>{card}</HoverCardTrigger>
      <HoverCardContent className="w-80">
        <TaskHoverContent task={task} />
      </HoverCardContent>
    </HoverCard>
  );
}
