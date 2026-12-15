"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, CheckCircle, Clock } from "lucide-react";
import { resolveStuckAction, escalateStuckAction } from "@/modules/ops/actions";
import { cn } from "@/lib/utils";

type TaskStatus = "STUCK";

type StuckTaskData = {
  id: string;
  title: string;
  period: string | null;
  status: TaskStatus;
  templateCode: string | null;
  isAdHoc: boolean;
  stuckAt: Date | string | null;
  stuckNote: string | null;
  stuckLevel: string | null;
  customerId: string | null;
  customer: { id: string; name: string; fileCode: string | null } | null;
  category: { id: string; name: string; code: string } | null;
  assigneeId: string | null;
  executorId?: string | null;
  managerId: string | null;
  hoursStuck: number;
};

interface StuckBoardProps {
  tasks: StuckTaskData[];
  currentUserId: string;
  currentUserRole: string;
  usersList: { id: string; name: string }[];
}

export function StuckBoard({ tasks, currentUserId, currentUserRole, usersList }: StuckBoardProps) {
  const [isPending, startTransition] = useTransition();
  const [resolveTaskId, setResolveTaskId] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const usersMap = new Map(usersList.map((u) => [u.id, u.name]));

  const handleResolve = async (taskId: string) => {
    const note = resolutionNote.trim();
    if (!note) {
      setErrorMsg("Vui lòng nhập phương án xử lý vướng mắc");
      return;
    }

    setErrorMsg(null);
    startTransition(async () => {
      const res = await resolveStuckAction(taskId, note);
      if (!res.success) {
        setErrorMsg(res.error ?? "Đã xảy ra lỗi");
      } else {
        setResolveTaskId(null);
        setResolutionNote("");
      }
    });
  };

  const handleEscalate = async (taskId: string) => {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await escalateStuckAction(taskId);
      if (!res.success) {
        setErrorMsg(res.error ?? "Đã xảy ra lỗi");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="space-y-6 bg-white dark:bg-zinc-950 p-6 rounded-lg border border-zinc-200 dark:border-zinc-800 ">

      {errorMsg && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200/50 p-4 text-xs font-medium text-red-700 dark:text-red-400 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Grid of Stuck Tasks */}
      <div className="grid gap-4 md:grid-cols-1">
        {tasks.map((task) => {
          const isResponsible = task.assigneeId === currentUserId;
          const isManager = task.managerId === currentUserId;
          const isAssignee = task.assigneeId === currentUserId;
          const canResolve = isResponsible || isManager || isAssignee || currentUserRole === "CEO" || currentUserRole === "MANAGER";
          
          const timeStuck = task.stuckAt ? new Date(task.stuckAt) : null;
          const formattedStuckTime = timeStuck ? timeStuck.toLocaleString("vi-VN") : "—";
          const hoursStuck = task.hoursStuck;

          return (
            <div
              key={task.id}
              className={cn(
                "rounded-lg border bg-white dark:bg-zinc-950 p-5  transition-all duration-200 border-red-200 dark:border-red-900/50 relative overflow-hidden",
                hoursStuck >= 4 ? "bg-red-50/10 dark:bg-red-950/5" : ""
              )}
            >
              {/* Alert indicator for long stuck times */}
              {hoursStuck >= 4 && (
                <div className="absolute top-0 left-0 right-0 h-1 bg-red-500" title="Vướng mắc quá 4 giờ!" />
              )}

              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div className="space-y-1">
                  <div className="flex items-center flex-wrap gap-2">
                    {(task.isAdHoc || task.templateCode) && (
                      <span className="text-[10px] font-mono bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-400 px-2 py-0.5 rounded font-bold">
                        {task.isAdHoc ? "Sự vụ" : task.templateCode}
                      </span>
                    )}
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                      {task.title}
                    </h3>
                    <span className={cn(
                       "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold",
                      task.stuckLevel === "MANAGER"
                        ? "bg-red-600 text-white"
                        : "bg-amber-500 text-white"
                    )}>
                      {task.stuckLevel === "MANAGER" ? "Cấp Quản lý" : "Cấp Chuyên viên (QC)"}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500">
                    Khách hàng: <strong className="text-zinc-800 dark:text-zinc-200">{task.customer?.name ?? "—"}</strong> · Phân hệ: <strong>{task.category?.name ?? "—"}</strong> · Kỳ: <strong>{task.period ?? "—"}</strong>
                  </p>
                </div>

                <div className="text-right text-xs text-zinc-500">
                  <div className="flex items-center gap-1 justify-end font-semibold text-red-600 dark:text-red-400">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Bị nghẽn {hoursStuck} giờ trước</span>
                  </div>
                  <span className="text-[10px] block mt-0.5 text-zinc-400">Báo lúc: {formattedStuckTime}</span>
                </div>
              </div>

              {/* Stuck Note */}
              <div className="rounded-lg bg-red-50/50 dark:bg-red-950/20 border border-red-100/50 dark:border-red-900/30 p-4 text-xs mb-4">
                <span className="font-bold text-red-800 dark:text-red-400 block mb-1">Nội dung vướng mắc từ nhân viên:</span>
                <p className="text-zinc-700 dark:text-zinc-300 italic">&ldquo;{task.stuckNote}&rdquo;</p>
              </div>

              {/* Staff Assignments */}
              <div className="flex flex-wrap items-center gap-6 text-xs text-zinc-500 mb-4 pb-4 border-b border-zinc-100 dark:border-zinc-900">
                <span>Người thực hiện: <strong className="text-zinc-700 dark:text-zinc-300">{usersMap.get(task.executorId ?? task.assigneeId ?? "") ?? "Chưa gán"}</strong></span>
                <span>Người phụ trách: <strong className="text-zinc-700 dark:text-zinc-300">{usersMap.get(task.assigneeId ?? "") ?? "Chưa gán"}</strong></span>
                <span>Quản lý (Manager): <strong className="text-zinc-700 dark:text-zinc-300">{usersMap.get(task.managerId ?? "") ?? "Chưa gán"}</strong></span>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {/* Resolve input panel trigger */}
                  {canResolve && resolveTaskId !== task.id && (
                    <button
                      onClick={() => {
                        setResolveTaskId(task.id);
                        setResolutionNote("");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white px-4 py-2 text-xs font-semibold transition-all "
                    >
                      <CheckCircle className="h-3.5 w-3.5" />
                      ✔ Chỉ đạo giải quyết
                    </button>
                  )}

                  {/* Manual escalation trigger */}
                  {task.stuckLevel === "REVIEWER" && (task.assigneeId === currentUserId) && (
                    <button
                      onClick={() => handleEscalate(task.id)}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600 px-3 py-2 text-xs font-semibold transition-all"
                    >
                      ⏫ Leo thang lên Quản lý
                    </button>
                  )}
                </div>
              </div>

              {/* Resolution Input Area */}
              {resolveTaskId === task.id && (
                <div className="mt-4 border-t border-zinc-100 dark:border-zinc-900 pt-4 space-y-3 animate-fadeIn">
                  <h4 className="text-xs font-bold text-zinc-700 dark:text-zinc-400">Phương án xử lý vướng mắc:</h4>
                  <textarea
                    rows={3}
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="Mô tả phương án xử lý, hướng chỉ đạo cho nhân viên..."
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      onClick={() => setResolveTaskId(null)}
                      className="rounded-lg border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 transition-all"
                    >
                      Hủy
                    </button>
                    <button
                      onClick={() => handleResolve(task.id)}
                      disabled={isPending}
                      className="rounded-lg bg-green-600 hover:bg-green-700 text-white px-3.5 py-2 text-xs font-semibold transition-all"
                    >
                      Xác nhận giải quyết
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {tasks.length === 0 && (
          <div className="rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 p-16 text-center">
            <h4 className="text-sm font-bold text-zinc-700 dark:text-zinc-300">Không có vướng mắc nào</h4>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
