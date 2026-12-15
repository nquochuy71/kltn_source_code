"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { TASK_STATUS_LABEL, TASK_STATUS_COLOR } from "@/lib/format";
import { useIsMobile } from "@/lib/use-mobile";
import { cn } from "@/lib/utils";
import { updateTaskStatus, loadMoreBoardTasks } from "./actions";
import { TaskColumn } from "./TaskColumn";
import { TaskCard } from "./TaskCard";
import { getManualTaskStatusOptions } from "./state-machine";
import { TaskPanel } from "./TaskPanel";
import { TaskNoteModal } from "./TaskNoteModal";
import type { PhaseSummary } from "@/modules/ops/phase-summary";
import type { TaskStatus } from "@prisma/client";
import { toast } from "sonner";

export type BoardTask = {
  id: string;
  title: string;
  type: string | null;
  period: string | null;
  status: TaskStatus;
  requiresReview: boolean;
  statusIsAutomatic: boolean;
  dueAt: string | null;
  customerName: string | null;
  fileCode: string | null;
  phase: number | null;
  assigneeName: string | null;
  reopened?: boolean;
  phases?: PhaseSummary[];
  parentTitle?: string | null;
  templateCode?: string | null;
};

export type Option = { id: string; name: string; managerId?: string | null; supervisorId?: string | null; fileCode?: string | null };

const COLUMN_ORDER = Object.keys(TASK_STATUS_LABEL) as TaskStatus[];

export function TaskBoard({
  tasks: initial,
  counts,
  customers,
  staff,
  managers,
  canManage,
  currentUserId,
}: {
  tasks: BoardTask[];
  counts: Record<string, number>;
  customers: Option[];
  staff: Option[];
  managers: Option[];
  canManage: boolean;
  currentUserId: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isMobile = useIsMobile();
  const [tasks, setTasks] = useState(initial);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [mobileStatus, setMobileStatus] = useState<TaskStatus>(COLUMN_ORDER[0]);
  const [pendingNoteDrop, setPendingNoteDrop] = useState<{
    taskId: string;
    from: TaskStatus;
    next: "WAITING_DOCS" | "STUCK";
  } | null>(null);
  const [updatingTaskIds, setUpdatingTaskIds] = useState<string[]>([]);
  const [loadingStatuses, setLoadingStatuses] = useState<Record<string, boolean>>({});
  const [prevInitial, setPrevInitial] = useState(initial);
  if (prevInitial !== initial) {
    setPrevInitial(initial);
    setTasks(initial);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    if (e.over) void moveTask(String(e.active.id), e.over.id as TaskStatus);
  }

  async function moveTask(taskId: string, next: TaskStatus, note?: string) {
    const cur = tasks.find((t) => t.id === taskId);
    if (!cur || cur.status === next || updatingTaskIds.includes(taskId)) return;
    if (cur.statusIsAutomatic) {
      toast.info("Trạng thái công việc này được tổng hợp tự động từ các bước con.");
      return;
    }
    if (!getManualTaskStatusOptions(cur.status, cur.type, cur.requiresReview).includes(next)) {
      toast.error(`Không thể chuyển từ "${TASK_STATUS_LABEL[cur.status]}" sang "${TASK_STATUS_LABEL[next]}"`);
      return;
    }

    if ((next === "WAITING_DOCS" || next === "STUCK") && note === undefined) {
      setPendingNoteDrop({ taskId, from: cur.status, next });
      return;
    }

    setUpdatingTaskIds(ids => [...ids, taskId]);
    try {
      const res = await updateTaskStatus(taskId, next, note);
      if (!res.ok) {
        toast.error(res.error || "Không thể chuyển trạng thái");
        return;
      }
      setTasks(ts => ts.map(t => t.id === taskId && t.status === cur.status ? { ...t, status: next } : t));
      setPendingNoteDrop(drop => drop?.taskId === taskId ? null : drop);
      toast.success(`Đã chuyển sang "${TASK_STATUS_LABEL[next]}"`);
    } catch {
      toast.error("Không thể kết nối máy chủ để chuyển trạng thái.");
    } finally {
      setUpdatingTaskIds(ids => ids.filter(id => id !== taskId));
      router.refresh();
    }
  }

  function handleNoteDropSubmit(note: string) {
    if (!pendingNoteDrop) return;
    const { taskId, from, next } = pendingNoteDrop;
    if (tasks.find(t => t.id === taskId)?.status !== from) {
      setPendingNoteDrop(null);
      toast.info("Trạng thái công việc đã thay đổi. Vui lòng thao tác lại.");
      return;
    }
    void moveTask(taskId, next, note);
  }

  async function handleLoadMore(status: TaskStatus) {
    if (loadingStatuses[status]) return;
    setLoadingStatuses((prev) => ({ ...prev, [status]: true }));

    try {
      const currentCount = tasks.filter((t) => t.status === status).length;
      const query = {
        q: searchParams.get("q") || undefined,
        assignee: searchParams.get("assignee") || undefined,
        customer: searchParams.get("customer") || undefined,
        due: searchParams.get("due") || undefined,
        period: searchParams.get("period") || undefined,
        category: searchParams.get("category") || undefined,
        from: searchParams.get("from") || undefined,
        to: searchParams.get("to") || undefined,
        mine: searchParams.get("mine") || undefined,
      };

      const res = await loadMoreBoardTasks({
        status,
        skip: currentCount,
        take: 25,
        query,
      });

      if (res.ok && res.data) {
        const newTasks = res.data.tasks;
        if (newTasks.length === 0) {
          toast.info("Đã hiển thị toàn bộ công việc trong cột");
        } else {
          setTasks((prev) => {
            const existing = new Set(prev.map((t) => t.id));
            const toAdd = newTasks.filter((t) => !existing.has(t.id));
            return [...prev, ...toAdd];
          });
        }
      } else {
        toast.error(res.error || "Không thể tải thêm công việc");
      }
    } catch {
      toast.error("Lỗi khi kết nối máy chủ");
    } finally {
      setLoadingStatuses((prev) => ({ ...prev, [status]: false }));
    }
  }

  const active = activeId ? tasks.find((t) => t.id === activeId) ?? null : null;

  return (
    <>

      <DndContext id="task-board" sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        {isMobile ? (
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 ">
            <div className="mb-3 -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {COLUMN_ORDER.map((status) => (
                <button
                  key={status}
                  onClick={() => setMobileStatus(status)}
                  className={cn(
                    "shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold",
                    status === mobileStatus
                      ? TASK_STATUS_COLOR[status]
                      : "bg-zinc-100 dark:bg-zinc-800 text-zinc-500",
                  )}
                >
                  {TASK_STATUS_LABEL[status]} <span className="num font-bold">{counts[status] ?? 0}</span>
                </button>
              ))}
            </div>
            <div className="h-[calc(100dvh-15rem)] min-h-[360px]">
              <TaskColumn
                fullWidth
                draggable={false}
                status={mobileStatus}
                tasks={tasks.filter((t) => t.status === mobileStatus)}
                total={counts[mobileStatus] ?? 0}
                onOpen={setSelected}
                onLoadMore={handleLoadMore}
                isLoadingMore={!!loadingStatuses[mobileStatus]}
                updatingTaskIds={updatingTaskIds}
              />
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 ">
            <div className="flex h-[calc(100vh-215px)] min-h-[440px] gap-3.5 overflow-x-auto pb-2">
              {COLUMN_ORDER.map((status) => (
                <TaskColumn
                  key={status}
                  status={status}
                  tasks={tasks.filter((t) => t.status === status)}
                  total={counts[status] ?? 0}
                  onOpen={setSelected}
                  onLoadMore={handleLoadMore}
                  isLoadingMore={!!loadingStatuses[status]}
                  updatingTaskIds={updatingTaskIds}
                />
              ))}
            </div>
          </div>
        )}
        <DragOverlay>{active ? <TaskCard task={active} overlay /> : null}</DragOverlay>
      </DndContext>

      <TaskPanel
        taskId={selected}
        onClose={() => setSelected(null)}
        canManage={canManage}
        currentUserId={currentUserId}
        customers={customers}
        staff={staff}
        managers={managers}
        onChanged={() => router.refresh()}
        onDeleted={(id) => {
          setTasks((ts) => ts.filter((t) => t.id !== id));
          setSelected(null);
          router.refresh();
        }}
      />

      {pendingNoteDrop && (
        <TaskNoteModal
          isOpen={true}
          type={pendingNoteDrop.next}
          pending={updatingTaskIds.includes(pendingNoteDrop.taskId)}
          onClose={() => setPendingNoteDrop(null)}
          onSubmit={handleNoteDropSubmit}
        />
      )}
    </>
  );
}
