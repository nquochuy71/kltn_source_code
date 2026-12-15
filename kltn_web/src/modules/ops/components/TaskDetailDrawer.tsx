"use client";
import { TaskActivityHistory } from "./TaskActivityHistory";

import { useState, useEffect, useCallback, useRef, useTransition } from "react";
import {
  X,
  Lock,
  Play,
  Clock,
  AlertTriangle,
  CheckCircle2,
  MessageSquare,
  History,
  Trash2,
  Send,
  UserCheck,
  Building2,
  ChevronRight,
  Pause,
  RotateCcw,
  ArrowLeft,
  ListChecks,
} from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetClose } from "@/components/ui/sheet";
import { TaskStatusSelect } from "./TaskStatusSelect";
import { DateField } from "@/components/ui/date-field";
import {
  getTaskDetailFullAction,
  updateTaskDetailAction,
  addTaskCommentAction,
  deleteTaskAction,
  getStaffAndCustomersListAction,
  startTaskAction,
  pauseTaskAction,
  resumeTaskAction,
  waitForDocsAction,
  docsReceivedAction,
  markStuckAction,
  revertTaskAction,
  completeTaskAction,
  toggleChecklistItemAction,
} from "../actions";
import { LiveTimer } from "./WorkBoard";
import { SubmitReviewModal } from "./SubmitReviewModal";
import { QcReviewButton } from "./QcReviewButton";
import { TaskDeliverablesSection } from "@/modules/tasks/components/TaskDeliverablesSection";
import type { TaskHandoverSnapshot } from "@/modules/tasks/handover-service";
import { usesAutomaticTaskStatus } from "@/modules/tasks/kind";
import { toast } from "sonner";
import { formatDate } from "@/lib/format";
import { TaskStatusBadge } from "@/components/common/StatusBadge";
import type { TaskStatus } from "@prisma/client";
import { cn } from "@/lib/utils";

interface ChecklistItem {
  id: string;
  title: string;
  isRequired?: boolean;
  done: boolean;
  order: number;
  dueAt?: string | null;
}

interface StepItem {
  id: string;
  title: string;
  phase: number;
  status: string;
  templateCode: string;
  benchmarkHours: number | null;
  actualHours: number | null;
  startedAt: string | null;
  pausedAt?: string | null;
  pausedSeconds?: number;
  hoursCapped?: boolean;
  completedAt: string | null;
  dueAt: string | null;
  assigneeName: string | null;
  executorId: string | null;
  executorName: string | null;
  isGate: boolean;
  requiresReview: boolean;
  isLocked?: boolean;
  blockedByGate?: string;
  stuckNote: string | null;
  waitNote: string | null;
  checklistCount?: number;
  checklistDoneCount?: number;
}

interface RevertLog {
  id: string;
  reason: string;
  createdAt: string;
}

interface TaskComment {
  id: string;
  body: string;
  createdAt: string;
  user: { id: string; name: string };
}

export interface TaskDetailFullData {
  id: string;
  title: string;
  type: string | null;
  parentTaskId: string | null;
  dossier: TaskHandoverSnapshot;
  period: string;
  status: string;
  phase: number;
  templateCode: string;
  benchmarkHours: number | null;
  actualHours: number | null;
  startedAt: string | null;
  pausedAt?: string | null;
  pausedSeconds?: number;
  hoursCapped?: boolean;
  completedAt: string | null;
  dueAt: string | null;
  note: string | null;
  stuckNote: string | null;
  waitNote: string | null;
  revertReason: string | null;
  customerId: string | null;
  customerName: string;
  customerCode: string;
  categoryId: string | null;
  categoryName: string;
  categoryCode: string;
  managerId: string | null;
  managerName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  executorId: string | null;
  executorName: string | null;
  reviewerName: string | null;
  isGate: boolean;
  requiresReview: boolean;
  isLocked: boolean;
  canManage: boolean;
  canApproveQc: boolean;
  steps: StepItem[];
  checklist: ChecklistItem[];
  reverts: RevertLog[];
  activity?: Parameters<typeof TaskActivityHistory>[0]["events"];
  comments: TaskComment[];
}

export type TaskDetailData = TaskDetailFullData;

interface Option {
  id: string;
  name: string;
  role?: string;
}

interface TaskDetailDrawerProps {
  taskId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

export function TaskDetailDrawer({
  taskId,
  isOpen,
  onClose,
  onChanged,
}: TaskDetailDrawerProps) {
  const [detail, setDetail] = useState<TaskDetailFullData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [submitTask, setSubmitTask] = useState<{ id: string; title: string } | null>(null);

  // Mobile swipe-to-close handling
  const dragStartY = useRef<number | null>(null);
  const [isMobile, setIsMobile] = useState(false);

  // Lists for dropdown options
  const [staff, setStaff] = useState<Option[]>([]);

  // Form states for editing
  const [title, setTitle] = useState("");
  const [period, setPeriod] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [selectedManager, setSelectedManager] = useState("");
  const [selectedAssignee, setSelectedAssignee] = useState("");
  const [note, setNote] = useState("");

  // Action inputs (Stuck / Wait / Revert notes)
  const [stuckModalOpen, setStuckModalOpen] = useState(false);
  const [stuckInputNote, setStuckInputNote] = useState("");
  const [waitModalOpen, setWaitModalOpen] = useState(false);
  const [waitInputNote, setWaitInputNote] = useState("");
  const [revertModalOpen, setRevertModalOpen] = useState(false);
  const [revertInputReason, setRevertInputReason] = useState("");

  // New comment input
  const [commentBody, setCommentBody] = useState("");

  // Subtask drill-down navigation history
  const [parentHistoryId, setParentHistoryId] = useState<string | null>(null);



  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const loadData = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const [resDetail, resOpts] = await Promise.all([
        getTaskDetailFullAction(id),
        getStaffAndCustomersListAction(),
      ]);

      if (resOpts.success && resOpts.data) {
        setStaff(resOpts.data.staff || []);
      }

      if (resDetail.success && resDetail.data) {
        const d = resDetail.data as TaskDetailFullData;
        setDetail(d);
        setTitle(d.title);
        setPeriod(d.period || "");
        setDueAt(d.dueAt ? d.dueAt.slice(0, 10) : "");
        setSelectedManager(d.managerId || "");
        setSelectedAssignee(d.assigneeId || "");
        setNote(d.note || "");
      } else {
        setError(resDetail.error || "Không thể nạp chi tiết công việc");
      }
    } catch {
      setError("Đã xảy ra lỗi khi nạp dữ liệu");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    if (isOpen && taskId) {
      const fetchData = async () => {
        setParentHistoryId(null);
        setLoading(true);
        setError(null);
        try {
          const [resDetail, resOpts] = await Promise.all([
            getTaskDetailFullAction(taskId),
            getStaffAndCustomersListAction(),
          ]);
          if (ignore) return;
          if (resOpts.success && resOpts.data) {
            setStaff(resOpts.data.staff || []);
          }
          if (resDetail.success && resDetail.data) {
            const d = resDetail.data as TaskDetailFullData;
            setDetail(d);
            setTitle(d.title);
            setPeriod(d.period || "");
            setDueAt(d.dueAt ? d.dueAt.slice(0, 10) : "");
            setSelectedManager(d.managerId || "");
            setSelectedAssignee(d.assigneeId || "");
            setNote(d.note || "");
          } else {
            setError(resDetail.error || "Không thể nạp chi tiết công việc");
          }
        } catch {
          if (!ignore) setError("Đã xảy ra lỗi khi nạp dữ liệu");
        } finally {
          if (!ignore) setLoading(false);
        }
      };
      fetchData();
    }
    return () => {
      ignore = true;
    };
  }, [isOpen, taskId]);

  const handleOpenSubtask = (subtaskId: string) => {
    if (!detail) return;
    setParentHistoryId(detail.id);
    loadData(subtaskId);
  };

  const handleBackToParent = () => {
    if (!parentHistoryId) return;
    const pId = parentHistoryId;
    setParentHistoryId(null);
    loadData(pId);
  };

  const handleQuickCompleteStep = (st: StepItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!detail) return;
    if (st.requiresReview && detail.type === "ADHOC_JOB") {
      setSubmitTask({ id: st.id, title: st.title });
      return;
    }
    startTransition(async () => {
      const res = await completeTaskAction(st.id);
      if (res.success) {
        toast.success(st.requiresReview ? "Đã làm xong — vui lòng nộp hồ sơ QC" : "Đã hoàn thành đầu việc");
        if (st.requiresReview) setSubmitTask({ id: st.id, title: st.title });
        if (detail) loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi hoàn thành đầu việc");
        if (res.error?.includes("Checklist bắt buộc")) {
          handleOpenSubtask(st.id);
        }
      }
    });
  };

  const handleToggleChecklist = (itemId: string, done: boolean) => {
    startTransition(async () => {
      const res = await toggleChecklistItemAction(itemId, done);
      if (res.success) {
        toast.success(done ? "Đã hoàn thành mục kiểm tra" : "Đã bỏ chọn mục kiểm tra");
        if (detail) loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Không thể cập nhật mục kiểm tra");
      }
    });
  };

  const handleQuickStartStep = (stepId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    startTransition(async () => {
      const res = await startTaskAction(stepId);
      if (res.success) {
        toast.success("Đã bắt đầu thực hiện đầu việc!");
        if (detail) loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi bắt đầu đầu việc");
      }
    });
  };

  const handleQuickPauseStep = (stepId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    startTransition(async () => {
      const res = await pauseTaskAction(stepId);
      if (res.success) {
        toast.success("Đã tạm dừng công việc");
        if (detail) loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi tạm dừng");
      }
    });
  };

  const handleQuickResumeStep = (stepId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    startTransition(async () => {
      const res = await resumeTaskAction(stepId);
      if (res.success) {
        toast.success("Tiếp tục thực hiện công việc");
        if (detail) loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi tiếp tục");
      }
    });
  };

  // Form Save Handler
  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;

    startTransition(async () => {
      const res = await updateTaskDetailAction(detail.id, {
        title,
        period,
        dueAt: dueAt || null,
        managerId: selectedManager || null,
        assigneeId: selectedAssignee || null,
        note,
      });

      if (res.success) {
        toast.success("Đã lưu cập nhật công việc");
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi lưu công việc");
      }
    });
  };

  // Timer & Status Actions Handlers
  const handleStartTask = () => {
    if (!detail) return;
    startTransition(async () => {
      const res = await startTaskAction(detail.id);
      if (res.success) {
        toast.success("Đã chuyển trạng thái sang Đang làm việc");
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi bắt đầu công việc");
      }
    });
  };

  const handlePauseTask = () => {
    if (!detail) return;
    startTransition(async () => {
      const res = await pauseTaskAction(detail.id);
      if (res.success) {
        toast.success("Đã tạm dừng công việc");
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi tạm dừng công việc");
      }
    });
  };

  const handleResumeTask = () => {
    if (!detail) return;
    startTransition(async () => {
      const res = await resumeTaskAction(detail.id);
      if (res.success) {
        toast.success("Đã tiếp tục làm việc");
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi tiếp tục công việc");
      }
    });
  };

  const handleRevertTask = () => {
    if (!detail) return;
    if (!revertInputReason.trim()) {
      toast.error("Vui lòng nhập lý do hoàn tác cụ thể");
      return;
    }
    startTransition(async () => {
      const res = await revertTaskAction(detail.id, revertInputReason);
      if (res.success) {
        toast.success("Đã hoàn tác công việc và yêu cầu làm lại!");
        setRevertModalOpen(false);
        setRevertInputReason("");
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi hoàn tác công việc");
      }
    });
  };

  const handleWaitForDocs = () => {
    if (!detail) return;
    startTransition(async () => {
      const res = await waitForDocsAction(detail.id, waitInputNote);
      if (res.success) {
        toast.success("Đã chuyển sang trạng thái Chờ tài liệu KH");
        setWaitModalOpen(false);
        setWaitInputNote("");
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi chuyển trạng thái chờ");
      }
    });
  };

  const handleDocsReceived = () => {
    if (!detail) return;
    startTransition(async () => {
      const res = await docsReceivedAction(detail.id);
      if (res.success) {
        toast.success("Xác nhận đã nhận đủ tài liệu từ khách hàng");
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi cập nhật nhận tài liệu");
      }
    });
  };

  const handleMarkStuck = () => {
    if (!detail) return;
    if (!stuckInputNote.trim()) {
      toast.error("Vui lòng nhập mô tả vướng mắc cụ thể");
      return;
    }
    startTransition(async () => {
      const res = await markStuckAction(detail.id, stuckInputNote);
      if (res.success) {
        toast.success("Đã báo cáo vướng mắc và chuyển cấp xử lý");
        setStuckModalOpen(false);
        setStuckInputNote("");
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi báo vướng mắc");
      }
    });
  };

  const handleCompleteTask = () => {
    if (!detail) return;
    if (detail.requiresReview && detail.type === "ADHOC_STEP" && detail.status === "IN_PROGRESS") {
      setSubmitTask({ id: detail.id, title: detail.title });
      return;
    }
    startTransition(async () => {
      const res = await completeTaskAction(detail.id);
      if (res.success) {
        toast.success(detail.requiresReview ? "Đã làm xong — vui lòng nộp hồ sơ QC" : "Đã hoàn thành công việc");
        if (detail.requiresReview) setSubmitTask({ id: detail.id, title: detail.title });
        loadData(detail.id);
        onChanged?.();
      } else {
        toast.error(res.error || "Lỗi khi hoàn thành công việc");
      }
    });
  };


  // Comments Handler
  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !commentBody.trim()) return;

    startTransition(async () => {
      const res = await addTaskCommentAction(detail.id, commentBody);
      if (res.success) {
        toast.success("Đã đăng bình luận");
        setCommentBody("");
        loadData(detail.id);
      } else {
        toast.error(res.error || "Không thể gửi bình luận");
      }
    });
  };



  // Delete Task Handler
  const handleDeleteTask = () => {
    if (!detail) return;
    if (!confirm("Bạn có chắc chắn muốn xoá công việc này?")) return;

    startTransition(async () => {
      const res = await deleteTaskAction(detail.id);
      if (res.success) {
        toast.success("Đã xoá công việc");
        onClose();
        onChanged?.();
      } else {
        toast.error(res.error || "Không thể xoá công việc");
      }
    });
  };

  const statusIsAutomatic = detail ? usesAutomaticTaskStatus(detail.type, detail.parentTaskId, detail.steps.length > 0) : false;

  return (
    <Sheet open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        hideClose
        className="flex flex-col overflow-hidden p-0 bg-white dark:bg-zinc-950"
      >
        {/* Sticky Header */}
        <div
          onTouchStart={(e) => {
            if (isMobile) dragStartY.current = e.touches[0].clientY;
          }}
          onTouchEnd={(e) => {
            if (
              dragStartY.current != null &&
              e.changedTouches[0].clientY - dragStartY.current > 70
            )
              onClose();
            dragStartY.current = null;
          }}
          className="shrink-0 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-3 shadow-2xs"
        >
          {isMobile && (
            <div
              className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-zinc-200 dark:bg-zinc-800"
              aria-hidden
            />
          )}

          {parentHistoryId && (
            <button
              type="button"
              onClick={handleBackToParent}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:text-brand-700 hover:underline mb-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Quay lại Kỳ làm việc
            </button>
          )}



          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SheetTitle className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                Chi tiết công việc
              </SheetTitle>
              {detail && (
                statusIsAutomatic ? (
                  <TaskStatusBadge value={detail.status as TaskStatus} />
                ) : (
                  <TaskStatusSelect
                    taskId={detail.id}
                    value={detail.status}
                    taskType={detail.type}
                    requiresReview={detail.requiresReview}
                    onChanged={async () => {
                      await loadData(detail.id);
                      onChanged?.();
                    }}
                    disabled={isPending || detail.isLocked}
                  />
                )
              )}
            </div>

            <SheetClose className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors">
              <X className="h-5 w-5" />
              <span className="sr-only">Đóng</span>
            </SheetClose>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {loading && !detail && (
            <div className="space-y-4 animate-pulse">
              <div className="h-8 rounded bg-zinc-100 dark:bg-zinc-800" />
              <div className="h-20 rounded bg-zinc-100 dark:bg-zinc-800" />
              <div className="h-40 rounded bg-zinc-100 dark:bg-zinc-800" />
            </div>
          )}

          {error && !detail && (
            <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-xs border border-red-200 dark:border-red-900">
              {error}
              <button
                onClick={() => taskId && loadData(taskId)}
                className="ml-2 underline font-semibold"
              >
                Thử lại
              </button>
            </div>
          )}

          {detail && (
            <>
              {/* Context Badges & Main Title */}
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300 uppercase tracking-wider">
                    {detail.categoryName}
                  </span>
                  <span className="text-[10px] font-mono font-semibold text-zinc-500 dark:text-zinc-400">
                    {detail.templateCode || `GĐ ${detail.phase}`}
                  </span>
                  {detail.isGate && (
                    <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-900 uppercase">
                      Gate Step
                    </span>
                  )}
                  {detail.period && (
                    <span className="text-[10px] font-mono text-zinc-400">
                      Kỳ: {detail.period}
                    </span>
                  )}
                  {detail.status === "IN_PROGRESS" && detail.startedAt && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 text-xs shadow-2xs">
                      <span className="text-[9px] uppercase font-bold text-orange-700 dark:text-orange-400">
                        {detail.pausedAt ? "Tạm dừng:" : "Đang tính giờ:"}
                      </span>
                      <LiveTimer
                        startedAt={detail.startedAt}
                        pausedSeconds={detail.pausedSeconds}
                        pausedAt={detail.pausedAt}
                      />
                    </div>
                  )}
                </div>

                <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50 leading-snug">
                  {detail.title}
                </h2>

                <div className="flex items-center gap-2 mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span>Khách hàng:</span>
                  <strong className="text-zinc-800 dark:text-zinc-200 font-semibold">
                    {detail.customerName}
                  </strong>
                  {detail.customerCode !== "—" && (
                    <span className="font-mono text-zinc-400">
                      ({detail.customerCode})
                    </span>
                  )}
                </div>
              </div>

              {/* Locked Warning */}
              {detail.isLocked && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 text-xs border border-amber-200 dark:border-amber-900/50">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>
                    Bước này đang bị khóa. Bạn cần hoàn thành bước Cửa khóa
                    của giai đoạn trước để mở tiếp.
                  </span>
                </div>
              )}

              {/* Quick Action Bar / Progress Bar */}
              {statusIsAutomatic ? (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/60 p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="text-zinc-400 block text-[10px] uppercase font-semibold">
                        Tiến độ hoàn thành kỳ
                      </span>
                      <span className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">
                        {detail.steps?.filter((s) => s.status === "SUBMITTED" || (s.status === "DONE" && !s.requiresReview)).length ?? 0} / {detail.steps?.length ?? 0} bước
                        <span className="ml-1.5 text-xs text-brand-600 dark:text-brand-400 font-semibold">
                          ({Math.round(((detail.steps?.filter((s) => s.status === "SUBMITTED" || (s.status === "DONE" && !s.requiresReview)).length ?? 0) / Math.max(1, detail.steps?.length ?? 1)) * 100)}%)
                        </span>
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="text-zinc-400 block text-[10px] uppercase font-semibold">
                        Hạn hoàn thành
                      </span>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {detail.dueAt ? formatDate(detail.dueAt) : "Chưa đặt"}
                      </span>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full bg-zinc-200 dark:bg-zinc-800 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-brand-500 h-2 rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          ((detail.steps?.filter((s) => s.status === "SUBMITTED" || (s.status === "DONE" && !s.requiresReview)).length ?? 0) /
                            Math.max(1, detail.steps?.length ?? 1)) *
                            100
                        )}%`,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 pt-1 border-t border-zinc-200/60 dark:border-zinc-800">
                    <span>Kỳ làm việc tự động hoàn thành khi 100% các bước con hoàn tất.</span>
                    {detail.steps && detail.steps.length > 0 && detail.steps.every((s) => s.status === "TODO") && !detail.steps[0].isLocked && (
                      <button
                        onClick={(e) => handleQuickStartStep(detail.steps![0].id, e)}
                        disabled={isPending}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-xs transition-colors shadow-2xs cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" /> Bắt đầu bước đầu ({detail.steps[0].templateCode})
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                      <div>
                        <span className="text-zinc-400 block text-[10px] uppercase font-semibold">
                          Hạn xử lý
                        </span>
                        <span className="font-bold text-zinc-800 dark:text-zinc-200">
                          {detail.dueAt ? formatDate(detail.dueAt) : "Chưa đặt"}
                        </span>
                      </div>
                      {detail.checklist.length > 0 && (
                        <div>
                          <span className="text-zinc-400 block text-[10px] uppercase font-semibold">
                            Checklist
                          </span>
                          <span className="font-bold text-brand-600 dark:text-brand-400">
                            {detail.checklist.filter((c) => c.done).length}/{detail.checklist.length} mục
                          </span>
                        </div>
                      )}
                      <div>
                        <span className="text-zinc-400 block text-[10px] uppercase font-semibold">
                          Thời gian thực tế
                        </span>
                        <div className="flex items-center gap-1.5 font-medium">
                          {detail.status === "IN_PROGRESS" && detail.startedAt ? (
                            <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800">
                              <LiveTimer
                                startedAt={detail.startedAt}
                                pausedSeconds={detail.pausedSeconds}
                                pausedAt={detail.pausedAt}
                              />
                            </div>
                          ) : detail.actualHours != null ? (
                            <span className="font-mono text-zinc-800 dark:text-zinc-200 font-bold">
                              {detail.actualHours}h
                            </span>
                          ) : (
                            <span className="text-zinc-400 font-mono">—</span>
                          )}
                          {detail.benchmarkHours != null && (
                            <span className="text-[10px] text-zinc-400">
                              (chuẩn ~{detail.benchmarkHours}h)
                            </span>
                          )}
                          {detail.hoursCapped && (
                            <span
                              className="text-[9px] px-1 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold"
                              title="Đã áp trần tối đa 200% định mức"
                            >
                              Capped
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="text-zinc-400 block text-[10px] uppercase font-semibold">
                        Người phụ trách
                      </span>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {detail.assigneeName || "Chưa gán"}
                      </span>
                    </div>
                  </div>

                  {/* Status Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-200/60 dark:border-zinc-800">
                    {detail.status === "TODO" && (
                      <button
                        onClick={handleStartTask}
                        disabled={isPending || detail.isLocked}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-xs transition-colors shadow-2xs cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" /> Bắt đầu làm việc
                      </button>
                    )}

                    {detail.status === "IN_PROGRESS" && (
                      <>
                        {detail.pausedAt ? (
                          <button
                            onClick={handleResumeTask}
                            disabled={isPending}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-xs transition-colors shadow-2xs cursor-pointer"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" /> Tiếp tục làm việc
                          </button>
                        ) : (
                          <button
                            onClick={handlePauseTask}
                            disabled={isPending}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold text-xs transition-colors cursor-pointer"
                          >
                            <Pause className="h-3.5 w-3.5" /> Tạm dừng
                          </button>
                        )}

                        <button
                          onClick={() => setWaitModalOpen(true)}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 font-semibold text-xs transition-colors cursor-pointer"
                        >
                          <Clock className="h-3.5 w-3.5" /> Chờ tài liệu KH
                        </button>

                        <button
                          onClick={() => setStuckModalOpen(true)}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-100 dark:bg-red-950/60 hover:bg-red-200 dark:hover:bg-red-900/60 text-red-700 dark:text-red-300 font-semibold text-xs transition-colors cursor-pointer"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" /> Báo vướng mắc
                        </button>

                        <button
                          onClick={handleCompleteTask}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition-colors ml-auto shadow-2xs cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> {detail.requiresReview ? "Nộp hồ sơ QC" : "Hoàn thành"}
                        </button>
                      </>
                    )}

                    {detail.status === "WAITING_DOCS" && (
                      <>
                        <button
                          onClick={handleDocsReceived}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-xs transition-colors cursor-pointer"
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Khách hàng đã gửi tài liệu
                        </button>

                        <button
                          onClick={handleCompleteTask}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition-colors ml-auto shadow-2xs cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Hoàn thành
                        </button>
                      </>
                    )}

                    {detail.status === "STUCK" && (
                      <div className="flex items-center gap-2 w-full text-xs text-red-600 font-medium bg-red-50 dark:bg-red-950/30 p-2 rounded-lg border border-red-200 dark:border-red-900">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />
                        <span>
                          Đã báo vướng mắc: {detail.stuckNote || "Chờ xử lý"}
                        </span>
                      </div>
                    )}

                    {(detail.status === "DONE" || detail.status === "REVIEW" || detail.status === "SUBMITTED") && (
                      <div className="flex items-center gap-2 w-full justify-between">
                        <button
                          onClick={() => setRevertModalOpen(true)}
                          disabled={isPending}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 font-semibold text-xs border border-rose-200 dark:border-rose-900 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Hoàn tác / Trả về làm lại
                        </button>

                        {detail.requiresReview && detail.status === "DONE" && (
                          <button type="button" onClick={() => setSubmitTask({ id: detail.id, title: detail.title })} className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-700">
                            <Send className="h-3.5 w-3.5" /> Nộp hồ sơ QC
                          </button>
                        )}
                        {detail.status === "REVIEW" && detail.canApproveQc && (
                          <QcReviewButton taskId={detail.id} onChanged={() => { loadData(detail.id); onChanged?.(); }} />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Wait / Stuck Input Modals inline */}
              {waitModalOpen && (
                <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/30 space-y-2">
                  <span className="text-xs font-semibold text-amber-800 dark:text-amber-300 block">
                    Ghi chú lý do chờ tài liệu:
                  </span>
                  <input
                    type="text"
                    value={waitInputNote}
                    onChange={(e) => setWaitInputNote(e.target.value)}
                    placeholder="Ví dụ: Chờ KH gửi bảng lương tháng 6..."
                    className="w-full text-xs rounded-lg border border-amber-300 dark:border-amber-800 p-2 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setWaitModalOpen(false)}
                      className="px-2.5 py-1 text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
                    >
                      Hủy
                    </button>
                    <button
                      onClick={handleWaitForDocs}
                      className="px-3 py-1 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700"
                    >
                      Xác nhận Chờ
                    </button>
                  </div>
                </div>
              )}

              {stuckModalOpen && (
                <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/30 space-y-2">
                  <span className="text-xs font-semibold text-red-800 dark:text-red-300 block">
                    Mô tả chi tiết vướng mắc:
                  </span>
                  <textarea
                    rows={2}
                    value={stuckInputNote}
                    onChange={(e) => setStuckInputNote(e.target.value)}
                    placeholder="Mô tả nguyên nhân nghẽn để Reviewer/Manager hỗ trợ..."
                    className="w-full text-xs rounded-lg border border-red-300 dark:border-red-800 p-2 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setStuckModalOpen(false)}
                      className="px-2.5 py-1 text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
                    >
                      Hủy
                    </button>
                    <button
                      onClick={handleMarkStuck}
                      className="px-3 py-1 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
                    >
                      Gửi Báo Vướng Mắc
                    </button>
                  </div>
                </div>
              )}

              {revertModalOpen && (
                <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/30 space-y-2">
                  <span className="text-xs font-semibold text-rose-800 dark:text-rose-300 block">
                    Lý do hoàn tác / yêu cầu làm lại:
                  </span>
                  <textarea
                    rows={2}
                    value={revertInputReason}
                    onChange={(e) => setRevertInputReason(e.target.value)}
                    placeholder="Mô tả sai sót hoặc yêu cầu bổ sung chứng từ..."
                    className="w-full text-xs rounded-lg border border-rose-300 dark:border-rose-800 p-2 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setRevertModalOpen(false)}
                      className="px-2.5 py-1 text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
                    >
                      Hủy
                    </button>
                    <button
                      onClick={handleRevertTask}
                      className="px-3 py-1 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                    >
                      Xác nhận Hoàn tác
                    </button>
                  </div>
                </div>
              )}

              {/* Edit Details Form (For Manager / Assignee) */}
              {detail.canManage ? (
                <form
                  onSubmit={handleSaveForm}
                  className="space-y-4 rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 bg-white dark:bg-zinc-950"
                >
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Cập nhật thông tin công việc
                  </h3>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Tiêu đề công việc
                      </label>
                      {detail.type === "CATEGORY_JOB" ||
                      detail.type === "MONTHLY_JOB" ? (
                        <div className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-300">
                          <Lock className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                          <span>{title}</span>
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          required
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                        />
                      )}
                    </div>

                    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Khách hàng
                      <input
                        readOnly
                        value={detail.customerId
                          ? `${detail.customerCode ? `[${detail.customerCode}] ` : ""}${detail.customerName}`
                          : "— Không gắn khách hàng —"}
                        title={detail.customerName}
                        className="mt-1 w-full rounded-lg border border-zinc-200 bg-zinc-100/60 px-3 py-1.5 text-xs text-zinc-900"
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                          Kỳ vận hành
                        </label>
                        {detail.type === "CATEGORY_JOB" ||
                        detail.type === "MONTHLY_JOB" ? (
                          <div className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-300">
                            <Lock className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                            <span>{period || "—"}</span>
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={period}
                            onChange={(e) => setPeriod(e.target.value)}
                            placeholder="YYYY-MM hoặc YYYY-Qx"
                            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                          Hạn chót hoàn thành
                        </label>
                        <DateField
                          value={dueAt}
                          onChange={setDueAt}
                          className="w-full"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                          Quản lý (Manager)
                        </label>
                        <select
                          value={selectedManager}
                          onChange={(e) => setSelectedManager(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none"
                        >
                          <option value="">— Chọn quản lý —</option>
                          {staff.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.role})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                          Người phụ trách (Assignee)
                        </label>
                        <select
                          value={selectedAssignee}
                          onChange={(e) => setSelectedAssignee(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none"
                        >
                          <option value="">— Chọn người phụ trách —</option>
                          {staff.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.role})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Ghi chú / Hướng dẫn
                      </label>
                      <textarea
                        rows={2}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Thêm ghi chú riêng cho công việc này..."
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-xs bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isPending}
                    className="w-full rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-xs py-2 transition-colors shadow-2xs"
                  >
                    Lưu thay đổi
                  </button>
                </form>
              ) : (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 bg-zinc-50/40 dark:bg-zinc-900/40 text-xs space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-zinc-400">Kỳ:</span>{" "}
                      <span className="font-semibold">{detail.period || "—"}</span>
                    </div>
                    <div>
                      <span className="text-zinc-400">Hạn chót:</span>{" "}
                      <span className="font-semibold">
                        {detail.dueAt ? formatDate(detail.dueAt) : "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400">Quản lý:</span>{" "}
                      <span className="font-semibold">
                        {detail.managerName || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400">Phụ trách:</span>{" "}
                      <span className="font-semibold">
                        {detail.assigneeName || "—"}
                      </span>
                    </div>
                  </div>
                  {detail.note && (
                    <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
                      <span className="text-zinc-400 block">Ghi chú:</span>
                      <p className="text-zinc-800 dark:text-zinc-200">
                        {detail.note}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Danh sách các đầu việc theo quy trình */}
              {detail.steps && detail.steps.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <ListChecks className="h-4 w-4 text-brand-500" />
                      <span>Danh sách đầu việc ({detail.steps.filter((s) => s.status === "SUBMITTED" || (s.status === "DONE" && !s.requiresReview)).length}/{detail.steps.length} hoàn thành)</span>
                    </h3>
                    <span className="font-mono text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      {Math.round(((detail.steps.filter((s) => s.status === "SUBMITTED" || (s.status === "DONE" && !s.requiresReview)).length) / Math.max(1, detail.steps.length)) * 100)}%
                    </span>
                  </div>

                  <div className="space-y-2">
                    {detail.steps.map((st) => (
                      <div
                        key={st.id}
                        onClick={() => handleOpenSubtask(st.id)}
                        className={cn(
                          "group flex flex-col gap-2 p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 transition-all",
                          st.isLocked
                            ? "opacity-60 bg-zinc-50/70 dark:bg-zinc-950/40 border-dashed cursor-pointer"
                            : "hover:border-brand-500  dark:hover:border-brand-500 cursor-pointer"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                              {st.templateCode}
                            </span>
                            <span className="font-semibold text-zinc-800 dark:text-zinc-100 text-xs truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                              {st.title}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {(st.isGate || st.requiresReview) && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                Gate
                              </span>
                            )}
                            {st.isLocked && (
                              <span title={st.blockedByGate ? `Chờ hoàn thành: ${st.blockedByGate}` : undefined} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700">
                                <Lock className="h-2.5 w-2.5" /> Khóa Gate
                              </span>
                            )}
                            {st.status === "IN_PROGRESS" && st.startedAt && (
                              <div className="px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800">
                                <LiveTimer
                                  startedAt={st.startedAt}
                                  pausedSeconds={st.pausedSeconds}
                                  pausedAt={st.pausedAt}
                                />
                              </div>
                            )}
                            <span className={cn(
                              "text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider",
                              st.status === "SUBMITTED" || (st.status === "DONE" && !st.requiresReview)
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                : st.status === "REVIEW"
                                ? "bg-purple-50 text-purple-700 dark:bg-purple-950 dark:text-purple-300 border border-purple-200 dark:border-purple-800"
                                : st.status === "IN_PROGRESS"
                                ? st.pausedAt
                                  ? "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                                  : "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
                                : st.status === "STUCK"
                                ? "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300 border border-red-200 dark:border-red-800"
                                : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                            )}>
                              {st.status === "IN_PROGRESS" && st.pausedAt ? "TẠM DỪNG" : st.status === "REVIEW" ? "CHỜ DUYỆT" : st.status === "DONE" && st.requiresReview ? "CHỜ NỘP QC" : st.status}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span>
                              Người làm:{" "}
                              <strong className="text-zinc-700 dark:text-zinc-200 font-medium">
                                {st.executorName || st.assigneeName || "Chưa gán"}
                              </strong>
                            </span>
                            <span className="font-mono text-[10px] text-zinc-400">
                              Chuẩn: ~{st.benchmarkHours ?? 1}h
                            </span>
                            {st.actualHours != null && (
                              <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                                Thực tế: {st.actualHours}h
                              </span>
                            )}
                            {st.hoursCapped && (
                              <span className="text-[9px] px-1 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold" title="Đã chặn trần 200% định mức">
                                Capped
                              </span>
                            )}
                            {st.checklistCount != null && st.checklistCount > 0 && (
                              <span
                                className={cn(
                                  "font-mono text-[10px] px-1.5 py-0.5 rounded font-semibold",
                                  st.checklistDoneCount === st.checklistCount
                                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                    : "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                                )}
                                title={`Đã hoàn thành ${st.checklistDoneCount ?? 0}/${st.checklistCount} mục checklist`}
                              >
                                ✓ {st.checklistDoneCount ?? 0}/{st.checklistCount} mục
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                            {st.isLocked ? (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold text-zinc-400 dark:text-zinc-500">
                                <Lock className="h-3 w-3" /> Bị khóa
                              </span>
                            ) : (
                              <>
                                {st.status === "TODO" && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleQuickStartStep(st.id, e)}
                                    disabled={isPending}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-brand-500 hover:bg-brand-600 text-white font-semibold text-[10px] transition-colors shadow-2xs cursor-pointer"
                                  >
                                    <Play className="h-3 w-3 fill-current" /> Bắt đầu
                                  </button>
                                )}

                                {st.status === "IN_PROGRESS" && (
                                  <>
                                    {st.pausedAt ? (
                                      <button
                                        type="button"
                                        onClick={(e) => handleQuickResumeStep(st.id, e)}
                                        disabled={isPending}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-brand-500 hover:bg-brand-600 text-white font-semibold text-[10px] transition-colors cursor-pointer"
                                      >
                                        <Play className="h-3 w-3 fill-current" /> Tiếp tục
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(e) => handleQuickPauseStep(st.id, e)}
                                        disabled={isPending}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold text-[10px] transition-colors cursor-pointer"
                                      >
                                        <Pause className="h-3 w-3" /> Tạm dừng
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={(e) => handleQuickCompleteStep(st, e)}
                                      disabled={isPending}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[10px] transition-colors shadow-2xs cursor-pointer"
                                    >
                                      <CheckCircle2 className="h-3 w-3" /> {st.requiresReview ? "Nộp hồ sơ QC" : "Hoàn thành"}
                                    </button>
                                  </>
                                )}
                                {st.status === "DONE" && st.requiresReview && (
                                  <button type="button" onClick={(e) => { e.stopPropagation(); setSubmitTask({ id: st.id, title: st.title }); }} className="inline-flex items-center gap-1 rounded-md bg-purple-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-purple-700">
                                    <Send className="h-3 w-3" /> Nộp hồ sơ QC
                                  </button>
                                )}
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => handleOpenSubtask(st.id)}
                              className="inline-flex items-center gap-0.5 text-zinc-400 hover:text-brand-600 dark:hover:text-brand-400 text-[11px] font-medium transition-colors ml-1 cursor-pointer"
                            >
                              Chi tiết <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <TaskDeliverablesSection taskId={detail.id} dossier={detail.dossier} onChanged={async () => {
                await loadData(detail.id);
                onChanged?.();
              }} />

              {/* Đầu mục kiểm tra / Checklist của task */}
              {detail.checklist && detail.checklist.length > 0 && (
                <div className="space-y-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <ListChecks className="h-4 w-4 text-brand-500" />
                      <span>
                        Đầu mục kiểm tra bắt buộc (
                        {detail.checklist.filter((c) => c.done).length}/{detail.checklist.length})
                      </span>
                    </h3>
                    <span className="font-mono text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      {Math.round(
                        (detail.checklist.filter((c) => c.done).length /
                          detail.checklist.length) *
                          100
                      )}
                      %
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div className="w-full bg-zinc-100 dark:bg-zinc-800 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-brand-500 h-1.5 rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (detail.checklist.filter((c) => c.done).length /
                            detail.checklist.length) *
                            100
                        )}%`,
                      }}
                    />
                  </div>

                  <div className="space-y-2">
                    {detail.checklist.map((item) => (
                      <label
                        key={item.id}
                        className={cn(
                          "flex items-start gap-3 p-3 rounded-lg border transition-all cursor-pointer select-none",
                          item.done
                            ? "bg-zinc-50/60 dark:bg-zinc-900/40 border-zinc-200/70 dark:border-zinc-800/70"
                            : item.isRequired
                            ? "bg-amber-50/30 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/40 hover:border-amber-300"
                            : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={item.done}
                          disabled={
                            isPending ||
                            detail.status === "DONE" ||
                            detail.status === "SUBMITTED"
                          }
                          onChange={(e) => handleToggleChecklist(item.id, e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                          <span
                            className={cn(
                              "text-xs block font-medium",
                              item.done
                                ? "text-zinc-400 dark:text-zinc-500 line-through"
                                : "text-zinc-800 dark:text-zinc-200"
                            )}
                          >
                            {item.title}
                          </span>
                          {item.isRequired && (
                            <span className="inline-block mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-100/60 dark:bg-amber-950/50 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/60">
                              Bắt buộc hoàn thành trước khi chốt
                            </span>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Trao đổi nội bộ (Internal Comments) */}
              <div className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <MessageSquare className="h-4 w-4 text-brand-500" />
                  <span>Trao đổi nội bộ ({detail.comments.length})</span>
                </h3>

                <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                  {detail.comments.length === 0 ? (
                    <p className="text-xs text-zinc-400 italic">
                      Chưa có trao đổi nào. Hãy để lại ý kiến hoặc hướng dẫn cho
                      nhóm.
                    </p>
                  ) : (
                    detail.comments.map((cm) => (
                      <div
                        key={cm.id}
                        className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/60 dark:border-zinc-800 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between text-[10px] text-zinc-400">
                          <strong className="text-zinc-800 dark:text-zinc-200 font-semibold">
                            {cm.user.name}
                          </strong>
                          <span>{formatDate(cm.createdAt)}</span>
                        </div>
                        <p className="text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">
                          {cm.body}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                {/* Comment Input */}
                <form onSubmit={handleAddComment} className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Viết bình luận hoặc hướng dẫn..."
                    className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                  <button
                    type="submit"
                    disabled={isPending || !commentBody.trim()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-xs transition-colors shadow-2xs disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" /> Gửi
                  </button>
                </form>
              </div>

              {/* Revert History Log */}
              <TaskActivityHistory events={detail.activity ?? []} />
              {detail.reverts.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-red-500 flex items-center gap-1.5">
                    <History className="h-4 w-4 text-red-500" />
                    <span>Lịch sử yêu cầu làm lại (Revert)</span>
                  </h3>

                  <div className="space-y-2">
                    {detail.reverts.map((rev) => (
                      <div
                        key={rev.id}
                        className="p-3 rounded-lg border border-red-200 dark:border-red-950 bg-red-50/50 dark:bg-red-950/20 text-xs space-y-1"
                      >
                        <div className="flex justify-between text-[10px] text-red-600 font-semibold">
                          <span>Yêu cầu chỉnh sửa</span>
                          <span>{formatDate(rev.createdAt)}</span>
                        </div>
                        <p className="text-zinc-800 dark:text-zinc-200">
                          {rev.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Action Footer */}
        {detail && (
          <div className="shrink-0 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-3 flex items-center justify-between text-xs">
            <a
              href={`/work?taskId=${detail.id}`}
              className="inline-flex items-center gap-1 text-brand-600 dark:text-brand-400 font-semibold hover:underline"
            >
              Mở trang công việc đầy đủ <ChevronRight className="h-4 w-4" />
            </a>

            {detail.canManage && (
              <button
                onClick={handleDeleteTask}
                disabled={isPending}
                className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 px-2.5 py-1.5 rounded-lg font-semibold transition-colors"
              >
                <Trash2 className="h-4 w-4" /> Xoá công việc
              </button>
            )}
          </div>
        )}
        {submitTask && (
          <SubmitReviewModal taskId={submitTask.id} taskTitle={submitTask.title} onClose={() => setSubmitTask(null)} onSubmitted={() => { const currentId = detail?.id; setSubmitTask(null); if (currentId) loadData(currentId); onChanged?.(); }} />
        )}
      </SheetContent>


    </Sheet>
  );
}
