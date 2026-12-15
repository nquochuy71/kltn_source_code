"use client";

import { useState, useTransition, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { QcReviewButton } from "@/modules/ops/components/QcReviewButton";
import { 
  Play, Pause, Clock, AlertTriangle, CheckCircle, 
  ChevronDown, ChevronUp, CheckSquare, ArrowLeft, 
  ShieldAlert
} from "lucide-react";
import { 
  startTaskAction, 
  pauseTaskAction, 
  waitForDocsAction, 
  docsReceivedAction, 
  completeTaskAction, 
  markStuckAction, 
  escalateStuckAction, 
  resolveStuckAction, 
  revertTaskAction,
  toggleChecklistItemAction 
} from "@/modules/ops/actions";
import { TaskTimer } from "./TaskTimer";
import { cn } from "@/lib/utils";

type TaskStatus = "TODO" | "IN_PROGRESS" | "WAITING_DOCS" | "REVIEW" | "STUCK" | "DONE" | "SUBMITTED";

type ChecklistItem = {
  id: string;
  title: string;
  done: boolean;
  order: number;
};

type TaskData = {
  id: string;
  title: string;
  period: string | null;
  status: TaskStatus;
  templateCode: string | null;
  phase: number | null;
  groupCode: string | null;
  benchmarkHours: number | null;
  actualHours: number | null;
  startedAt: Date | string | null;
  pausedAt: Date | string | null;
  pausedSeconds: number;
  waitStartedAt: Date | string | null;
  waitNote: string | null;
  stuckAt: Date | string | null;
  stuckNote: string | null;
  stuckLevel: string | null;
  resolutionNote: string | null;
  revertedAt: Date | string | null;
  revertReason: string | null;
  revertedById: string | null;
  customerId: string | null;
  customer: { id: string; name: string; fileCode: string | null } | null;
  category: { id: string; name: string; code: string } | null;
  stage: { id: string; name: string; order: number } | null;
  checklist: ChecklistItem[];
  assigneeId: string | null;
  managerId: string | null;
  executorId: string | null;
  canApproveQc?: boolean;
  template: { isGate: boolean } | null;
};

interface WorkbenchProps {
  tasks: TaskData[];
  currentUserId: string;
  currentUserRole: string;
  usersList: { id: string; name: string }[];
}

const STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: "Chưa bắt đầu",
  IN_PROGRESS: "Đang làm",
  WAITING_DOCS: "Chờ tài liệu",
  REVIEW: "Chờ duyệt",
  STUCK: "Vướng mắc",
  DONE: "Hoàn thành",
  SUBMITTED: "Đã phê duyệt (QC)",
};

const STATUS_COLORS: Record<TaskStatus, string> = {
  TODO: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  IN_PROGRESS: "bg-blue-50 text-blue-700 dark:bg-blue-950/20 dark:text-blue-400 border border-blue-200/50",
  WAITING_DOCS: "bg-orange-50 text-orange-700 dark:bg-orange-950/20 dark:text-orange-400 border border-orange-200/50",
  REVIEW: "bg-purple-50 text-purple-700 dark:bg-purple-950/20 dark:text-purple-400 border border-purple-200/50",
  STUCK: "bg-red-50 text-red-700 dark:bg-red-950/20 dark:text-red-400 border border-red-200/50 animate-pulse",
  DONE: "bg-green-50 text-green-700 dark:bg-green-950/20 dark:text-green-400 border border-green-200/50",
  SUBMITTED: "bg-brand-50 text-brand-700 dark:bg-brand-950/20 dark:text-brand-400 border border-brand-200/50",
};

export function Workbench({ tasks, currentUserId, currentUserRole, usersList }: WorkbenchProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"active" | "completed">("active");
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const searchParams = useSearchParams();
  const queryTaskId = searchParams.get("taskId");

  useEffect(() => {
    if (queryTaskId) {
      const targetTask = tasks.find((t) => t.id === queryTaskId);
      if (targetTask) {
        const isCompleted = targetTask.status === "DONE" || targetTask.status === "SUBMITTED";
        const targetTab = isCompleted ? "completed" : "active";

        // Wait for rendering to complete before scrolling
        const timer = setTimeout(() => {
          setActiveTab(targetTab);
          setExpandedTask(queryTaskId);

          const el = document.getElementById(`task-card-${queryTaskId}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            // Highlight container
            el.classList.add("ring-2", "ring-brand-500");
            const highlightTimer = setTimeout(() => {
              el.classList.remove("ring-2", "ring-brand-500");
            }, 3000);
            return () => clearTimeout(highlightTimer);
          }
        }, 150);

        return () => clearTimeout(timer);
      }
    }
  }, [queryTaskId, tasks]);

  // Modals state
  const [modalType, setModalType] = useState<"stuck" | "wait" | "resolve" | "revert" | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [modalInput, setModalInput] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const usersMap = new Map(usersList.map((u) => [u.id, u.name]));

  // Filter tasks based on tabs
  const filteredTasks = tasks.filter((t) => {
    const isCompleted = t.status === "DONE" || t.status === "SUBMITTED";
    return activeTab === "completed" ? isCompleted : !isCompleted;
  });

  const handleAction = async (actionFn: () => Promise<{ success: boolean; error?: string }>) => {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await actionFn();
      if (!res.success) {
        setErrorMsg(res.error ?? "Đã xảy ra lỗi hệ thống");
      } else {
        closeModal();
      }
    });
  };

  const openModal = (taskId: string, type: "stuck" | "wait" | "resolve" | "revert") => {
    setSelectedTaskId(taskId);
    setModalType(type);
    setModalInput("");
    setErrorMsg(null);
  };

  const closeModal = () => {
    setModalType(null);
    setSelectedTaskId(null);
    setModalInput("");
  };

  const submitModal = () => {
    if (!selectedTaskId) return;
    const input = modalInput.trim();
    if (!input && (modalType === "stuck" || modalType === "resolve" || modalType === "revert")) {
      setErrorMsg("Vui lòng điền nội dung chi tiết");
      return;
    }

    if (modalType === "stuck") {
      handleAction(() => markStuckAction(selectedTaskId, input));
    } else if (modalType === "wait") {
      handleAction(() => waitForDocsAction(selectedTaskId, input));
    } else if (modalType === "resolve") {
      handleAction(() => resolveStuckAction(selectedTaskId, input));
    } else if (modalType === "revert") {
      handleAction(() => revertTaskAction(selectedTaskId, input));
    }
  };

  return (
    <div className="space-y-6">
      {/* Workbench Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 md:text-2xl flex items-center gap-2">
            <span>Bàn làm việc của tôi</span>
          </h1>
          <p className="text-xs text-zinc-500">
            Nơi ghi nhận thời gian thực tế, checklist và báo cáo tiến độ công việc được phân công.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200/50 p-4 text-xs font-medium text-red-700 dark:text-red-400 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tabs Menu */}
      <div className="flex border-b border-zinc-200 dark:border-zinc-800">
        <button
          onClick={() => setActiveTab("active")}
          className={cn(
            "px-5 py-3 text-xs font-semibold border-b-2 transition-all",
            activeTab === "active"
              ? "border-brand-500 text-brand-600 dark:text-brand-400"
              : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
          )}
        >
          Nhiệm vụ đang làm ({tasks.filter((t) => t.status !== "DONE" && t.status !== "SUBMITTED").length})
        </button>
        <button
          onClick={() => setActiveTab("completed")}
          className={cn(
            "px-5 py-3 text-xs font-semibold border-b-2 transition-all",
            activeTab === "completed"
              ? "border-brand-500 text-brand-600 dark:text-brand-400"
              : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
          )}
        >
          Đã hoàn thành ({tasks.filter((t) => t.status === "DONE" || t.status === "SUBMITTED").length})
        </button>
      </div>

      {/* Tasks List */}
      <div className="space-y-4">
        {filteredTasks.map((task) => {
          const isExpanded = expandedTask === task.id;
          const isGateTask = task.template?.isGate ?? false;
          
          // QC role check
          const isResponsible = task.assigneeId === currentUserId;
          const isManager = task.managerId === currentUserId;
          const canQCApprove = isResponsible || isManager || currentUserRole === "CEO" || currentUserRole === "MANAGER";

          return (
            <div
              key={task.id}
              id={`task-card-${task.id}`}
              className={cn(
                "rounded-lg border bg-white dark:bg-zinc-950 p-5  transition-all duration-200",
                task.status === "IN_PROGRESS"
                  ? "border-blue-200 dark:border-blue-900 ring-1 ring-blue-100 dark:ring-blue-950/20"
                  : "border-zinc-200 dark:border-zinc-800"
              )}
            >
              {/* Card Header Info */}
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div className="space-y-1">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-[10px] font-mono bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 px-2 py-0.5 rounded font-bold">
                      {task.templateCode ?? "SOP"}
                    </span>
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                      {task.title}
                    </h3>
                    {isGateTask && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-400">
                        <ShieldAlert className="h-3 w-3" />
                        QC / Cửa khóa
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500">
                    Khách hàng: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{task.customer?.name ?? "—"}</span> ({task.customer?.fileCode ?? "—"}) · Kỳ: <span className="font-semibold">{task.period ?? "—"}</span>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {/* Realtime clock ticker */}
                  <TaskTimer startedAt={task.startedAt} pausedSeconds={task.pausedSeconds} status={task.status} />

                  <span className={cn("inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-semibold", STATUS_COLORS[task.status])}>
                    {STATUS_LABELS[task.status]}
                  </span>
                </div>
              </div>

              {/* Extra details (revert notes, stuck notes, wait notes) */}
              <div className="space-y-2 mb-4">
                {task.revertedAt && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200/40 p-3.5 text-xs">
                    <span className="font-bold text-amber-800 dark:text-amber-400 block mb-0.5">↩ QC Yêu cầu làm lại:</span>
                    <p className="text-zinc-600 dark:text-zinc-300 italic">&ldquo;{task.revertReason}&rdquo;</p>
                    <span className="block text-[10px] text-zinc-400 mt-1">Được phê duyệt lại bởi: {usersMap.get(task.revertedById ?? "") ?? "QC Manager"}</span>
                  </div>
                )}

                {task.status === "STUCK" && task.stuckNote && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/10 border border-red-200/40 p-3.5 text-xs">
                    <span className="font-bold text-red-800 dark:text-red-400 block mb-0.5">⚠️ Chi tiết vướng mắc (Mức: {task.stuckLevel}):</span>
                    <p className="text-zinc-600 dark:text-zinc-300 italic">&ldquo;{task.stuckNote}&rdquo;</p>
                  </div>
                )}

                {task.status === "WAITING_DOCS" && task.waitNote && (
                  <div className="rounded-lg bg-orange-50 dark:bg-orange-950/10 border border-orange-200/40 p-3.5 text-xs">
                    <span className="font-bold text-orange-800 dark:text-orange-400 block mb-0.5">⏱ Lý do chờ tài liệu:</span>
                    <p className="text-zinc-600 dark:text-zinc-300 italic">&ldquo;{task.waitNote}&rdquo;</p>
                  </div>
                )}

                {task.resolutionNote && (
                  <div className="rounded-lg bg-green-50/50 dark:bg-green-950/10 border border-green-200/40 p-3.5 text-xs">
                    <span className="font-bold text-green-800 dark:text-green-400 block mb-0.5">✔ Phương án xử lý vướng mắc:</span>
                    <p className="text-zinc-600 dark:text-zinc-300 italic">&ldquo;{task.resolutionNote}&rdquo;</p>
                  </div>
                )}
              </div>

              {/* Time track progress */}
              <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500 border-t border-zinc-100 dark:border-zinc-900 pt-3.5 mb-4">
                <div className="flex items-center gap-4">
                  <span>Giờ quy chuẩn: <strong className="text-zinc-700 dark:text-zinc-300">{task.benchmarkHours ?? 1}h</strong></span>
                  {task.actualHours !== null && (
                    <span>Thời gian thực làm: <strong className="text-zinc-700 dark:text-zinc-300">{task.actualHours.toFixed(2)}h</strong></span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span>Phụ trách: <strong className="text-zinc-700 dark:text-zinc-300">{usersMap.get(task.assigneeId ?? "") ?? "Chưa gán"}</strong></span>
                </div>
              </div>

              {/* Action Buttons Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3.5 border-t border-zinc-100 dark:border-zinc-900">
                {/* Actions Trigger Panel */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Status TODO actions */}
                  {task.status === "TODO" && (
                    <button
                      onClick={() => handleAction(() => startTaskAction(task.id))}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 text-xs font-semibold transition-all"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      ▷ Bắt đầu làm
                    </button>
                  )}

                  {/* Status IN_PROGRESS actions */}
                  {task.status === "IN_PROGRESS" && (
                    <>
                      <button
                        onClick={() => handleAction(() => pauseTaskAction(task.id))}
                        disabled={isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300 px-3 py-2 text-xs font-semibold transition-all"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        ⏸ Tạm dừng
                      </button>
                      <button
                        onClick={() => openModal(task.id, "wait")}
                        disabled={isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300 px-3 py-2 text-xs font-semibold transition-all"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        ⏱ Chờ tài liệu
                      </button>
                      <button
                        onClick={() => openModal(task.id, "stuck")}
                        disabled={isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900 text-red-600 dark:text-red-400 px-3 py-2 text-xs font-semibold transition-all"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        ⚠️ Báo vướng mắc
                      </button>
                      <button
                        onClick={() => handleAction(() => completeTaskAction(task.id))}
                        disabled={isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white px-4 py-2 text-xs font-semibold transition-all "
                      >
                        <CheckCircle className="h-3.5 w-3.5" />
                        ✔ Hoàn thành
                      </button>
                    </>
                  )}

                  {/* Status WAITING_DOCS actions */}
                  {task.status === "WAITING_DOCS" && (
                    <button
                      onClick={() => handleAction(() => docsReceivedAction(task.id))}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 text-xs font-semibold transition-all"
                    >
                      <CheckCircle className="h-3.5 w-3.5" />
                      🗎 Đã nhận tài liệu KH
                    </button>
                  )}

                  {/* Status STUCK actions */}
                  {task.status === "STUCK" && (
                    <>
                      {/* Executor can manually escalate if level is REVIEWER */}
                      {task.stuckLevel === "REVIEWER" && (task.assigneeId === currentUserId || task.executorId === currentUserId) && (
                        <button
                          onClick={() => handleAction(() => escalateStuckAction(task.id))}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-xs font-semibold transition-all"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          ⏫ Leo thang quản lý
                        </button>
                      )}
                      
                      {/* Reviewer / Manager can resolve */}
                      {((task.stuckLevel === "REVIEWER" && isResponsible) || (task.stuckLevel === "MANAGER" && isManager) || currentUserRole === "CEO" || currentUserRole === "MANAGER") && (
                        <button
                          onClick={() => openModal(task.id, "resolve")}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white px-4 py-2 text-xs font-semibold transition-all"
                        >
                          <CheckCircle className="h-3.5 w-3.5" />
                          ✔ Giải quyết vướng mắc
                        </button>
                      )}
                    </>
                  )}

                  {/* QC Approval Actions for Gate templates */}
                  {task.status === "REVIEW" && task.canApproveQc && (
                    <>
                      {canQCApprove && (
                        <QcReviewButton taskId={task.id} onChanged={() => router.refresh()} />
                      )}
                      {canQCApprove && (
                        <button
                          onClick={() => openModal(task.id, "revert")}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600 dark:border-red-900/50 dark:hover:bg-red-950/20 px-3 py-2 text-xs font-semibold transition-all"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          ↩ Trả về (Revert)
                        </button>
                      )}
                    </>
                  )}

                  {/* Standard completed tasks, manager/CEO can revert to fix */}
                  {(task.status === "DONE" || task.status === "SUBMITTED") && !isGateTask && canQCApprove && (
                    <button
                      onClick={() => openModal(task.id, "revert")}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600 dark:border-red-900/50 dark:hover:bg-red-950/20 px-3 py-2 text-xs font-semibold transition-all"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      ↩ Trả về làm lại (Revert)
                    </button>
                  )}
                </div>

                {/* Collapsible Checklist Toggle */}
                <button
                  onClick={() => setExpandedTask(isExpanded ? null : task.id)}
                  className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 font-semibold"
                >
                  <CheckSquare className="h-4 w-4" />
                  <span>Checklist ({task.checklist.filter((c) => c.done).length}/{task.checklist.length})</span>
                  {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
              </div>

              {/* Checklist details drawer */}
              {isExpanded && (
                <div className="mt-4 border-t border-zinc-100 dark:border-zinc-900 pt-4 space-y-2.5 animate-fadeIn">
                  <h4 className="text-xs font-bold text-zinc-700 dark:text-zinc-400 mb-2">Đầu mục cần làm (Checklist):</h4>
                  {task.checklist.map((item) => (
                    <label
                      key={item.id}
                      className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-900/50 cursor-pointer select-none transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={item.done}
                        disabled={isPending || task.status === "DONE" || task.status === "SUBMITTED"}
                        onChange={(e) => handleAction(() => toggleChecklistItemAction(item.id, e.target.checked))}
                        className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                      />
                      <span className={cn("text-xs", item.done ? "text-zinc-400 line-through" : "text-zinc-700 dark:text-zinc-300 font-medium")}>
                        {item.title}
                      </span>
                    </label>
                  ))}
                  {task.checklist.length === 0 && (
                    <p className="text-xs text-zinc-400 italic">Không có checklist con nào được cấu hình cho bước này.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {filteredTasks.length === 0 && (
          <div className="rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 p-12 text-center">
            <div className="text-3xl mb-2">📂</div>
            <h4 className="text-sm font-bold text-zinc-700 dark:text-zinc-300">Không có công việc nào</h4>
            <p className="text-xs text-zinc-500 mt-1">Không có công việc nào khớp với phân loại tab được hiển thị.</p>
          </div>
        )}
      </div>

      {/* Inputs Modal */}
      {modalType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-6 shadow-xl space-y-4">
            <div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50 uppercase tracking-wider">
                {modalType === "stuck" && "Báo cáo vướng mắc (Stuck)"}
                {modalType === "wait" && "Chờ tài liệu khách hàng"}
                {modalType === "resolve" && "Ghi phương án giải quyết vướng mắc"}
                {modalType === "revert" && "Lý do trả lại công việc (Revert)"}
              </h3>
              <p className="text-xs text-zinc-500 mt-1">
                {modalType === "stuck" && "Nêu rõ nguyên nhân vướng mắc (thiếu hồ sơ, lỗi hệ thống...) để Reviewer/Manager xử lý."}
                {modalType === "wait" && "Nhập lý do chi tiết hoặc danh mục tài liệu cần khách hàng bổ sung."}
                {modalType === "resolve" && "Nhập hướng chỉ đạo/giải pháp xử lý vướng mắc để nhân viên tiếp tục làm."}
                {modalType === "revert" && "Nhập nội dung sai sót cần kiểm tra hoặc điều chỉnh lại."}
              </p>
            </div>

            <textarea
              rows={4}
              value={modalInput}
              onChange={(e) => setModalInput(e.target.value)}
              placeholder="Nhập nội dung chi tiết tại đây..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3.5 py-2.5 text-xs text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                onClick={closeModal}
                disabled={isPending}
                className="rounded-lg border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 transition-all"
              >
                Hủy bỏ
              </button>
              <button
                onClick={submitModal}
                disabled={isPending}
                className="rounded-lg bg-brand-500 hover:bg-brand-600 text-white px-4 py-2.5 text-xs font-semibold transition-all "
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
