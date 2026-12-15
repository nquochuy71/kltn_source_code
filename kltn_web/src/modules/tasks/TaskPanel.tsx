"use client";

import { TaskActivityHistory } from "@/modules/ops/components/TaskActivityHistory";

import { useCallback, useEffect, useState, useRef, useTransition } from "react";
import {
  Trash2,
  Lock,
  X,
  AlertTriangle,
  Clock,
  History,
  FileText,
} from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetClose } from "@/components/ui/sheet";
import { useIsMobile } from "@/lib/use-mobile";
import { formatDate } from "@/lib/format";
import { TaskStatusSelect } from "./TaskStatusSelect";
import { WorkBoard, type WorkTask } from "@/modules/ops/components/WorkBoard";
import { executorCandidates } from "@/lib/org";
import { isParentJob, usesAutomaticTaskStatus } from "./kind";
import { getTaskDetail, updateTask, deleteTask, addTaskComment } from "./actions";
import { ComboSelect } from "@/components/common/ComboSelect";
import type { Option } from "./TaskBoard";
import type { TaskStatus } from "@prisma/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { TaskDeliverablesSection } from "./components/TaskDeliverablesSection";
import type { TaskHandoverSnapshot } from "./handover-service";
import { isStepComplete } from "@/modules/ops/parent-status";

type Detail = {
  canDelete?: boolean;
  id: string;
  title: string;
  type: string | null;
  period: string | null;
  status: TaskStatus;
  requiresReview?: boolean;
  dueAt: string | null;
  note: string | null;
  stuckNote?: string | null;
  waitNote?: string | null;
  revertReason?: string | null;
  revertedAt?: string | null;
  customerId: string | null;
  customerName?: string | null;
  customerFileCode?: string | null;
  managerId: string | null;
  assigneeId: string | null;
  executorId: string | null;
  parentTaskId: string | null;
  dossier: TaskHandoverSnapshot;
  checklist: {
    id: string;
    title: string;
    done: boolean;
    isRequired?: boolean;
    dueAt: string | null;
    customerId?: string | null;
    customerName?: string | null;
  }[];
  comments: { id: string; body: string; createdAt: string; user: { name: string } | null }[];
  activity?: Parameters<typeof TaskActivityHistory>[0]["events"];
  reverts?: { id: string; revertedAt: string; revertReason: string; revertedById?: string }[];
  steps?: WorkTask[];
};

const toDateInput = (d: string | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const inputCls =
  "mt-0.5 h-9 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100";

export function TaskPanel({
  taskId,
  onClose,
  canManage,
  currentUserId,
  customers,
  staff,
  managers,
  onChanged,
  onDeleted,
}: {
  taskId: string | null;
  onClose: () => void;
  canManage: boolean;
  currentUserId: string;
  customers: Option[];
  staff: Option[];
  managers: Option[];
  onChanged: () => void;
  onDeleted: (id: string) => void;
}) {
  const isMobile = useIsMobile();
  const dragStartY = useRef<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<"main" | "history">("main");

  const [prevTaskId, setPrevTaskId] = useState<string | null>(null);
  if (prevTaskId !== taskId) {
    setPrevTaskId(taskId);
    if (!taskId) {
      setDetail(null);
      setError(null);
    }
  }

  const [mgr, setMgr] = useState("");
  const [asg, setAsg] = useState("");

  const [prevDetail, setPrevDetail] = useState<Detail | null>(null);
  if (prevDetail !== detail) {
    setPrevDetail(detail);
    setMgr(detail?.managerId ?? "");
    setAsg(detail?.assigneeId ?? "");
  }

  const currentCustomer = customers.find((c) => c.id === detail?.customerId);
  const customerName = detail?.customerName ?? currentCustomer?.name;
  const customerCode = detail?.customerFileCode ?? currentCustomer?.fileCode;
  const customerLabel = customerName
    ? `${customerCode ? `[${customerCode}] ` : ""}${customerName}`
    : "— Không gắn khách hàng —";
  const withCurrent = (list: Option[], curId: string) =>
    curId && !list.some((u) => u.id === curId) ? [...staff.filter((u) => u.id === curId), ...list] : list;
  const managerOpts = withCurrent(managers, mgr);
  const assigneeOpts = withCurrent(executorCandidates(mgr, staff), asg);

  const load = useCallback(async (id: string) => {
    try {
      const res = await getTaskDetail(id);
      if (res.ok) {
        setDetail(res.data as Detail);
        setError(null);
      } else {
        setError(res.error || "Không thể tải chi tiết");
      }
    } catch {
      setError("Không thể tải chi tiết");
    }
  }, []);

  useEffect(() => {
    if (!taskId) return;
    let ignore = false;
    getTaskDetail(taskId).then((res) => {
      if (ignore) return;
      if (res.ok) {
        setDetail(res.data as Detail);
        setError(null);
      } else {
        setError(res.error || "Không thể tải chi tiết");
      }
    });
    return () => {
      ignore = true;
    };
  }, [taskId]);

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!detail) return;
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await updateTask(detail.id, fd);
      if (res.ok) {
        toast.success("Đã lưu công việc");
        load(detail.id);
        onChanged();
      } else {
        toast.error(res.error || "Không thể lưu");
      }
    });
  };

  const handleAddComment = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!detail) return;
    const form = e.currentTarget;
    const fd = new FormData(form);
    startTransition(async () => {
      const res = await addTaskComment(detail.id, fd);
      if (res.ok) {
        toast.success("Đã gửi bình luận");
        form.reset();
        load(detail.id);
      } else {
        toast.error(res.error || "Lỗi gửi bình luận");
      }
    });
  };

  const handleDelete = () => {
    if (!detail) return;
    if (!confirm("Bạn có chắc chắn muốn xóa công việc này?")) return;
    startTransition(async () => {
      const res = await deleteTask(detail.id);
      if (res.ok) {
        toast.success("Đã xóa công việc");
        onDeleted(detail.id);
      } else {
        toast.error(res.error || "Lỗi xóa công việc");
      }
    });
  };

  // Tính toán tiến độ công việc trực quan (Task 4.3)
  const isParent = detail
    ? isParentJob(detail.type, detail.parentTaskId) ||
      ((detail.steps?.length ?? 0) > 0) ||
      detail.parentTaskId === null
    : false;
  const totalSteps = detail?.steps?.length ?? 0;
  const doneSteps = detail?.steps?.filter(isStepComplete).length ?? 0;
  const statusIsAutomatic = detail ? usesAutomaticTaskStatus(detail.type, detail.parentTaskId, totalSteps > 0) : false;

  const progressPercent = isParent
    ? totalSteps > 0
      ? Math.round((doneSteps / totalSteps) * 100)
      : detail?.status === "DONE"
      ? 100
      : 0
    : detail?.status === "DONE"
    ? 100
    : detail?.status === "IN_PROGRESS"
    ? 50
    : 0;

  // Nhận diện cảnh báo vướng mắc / chờ chứng từ (Task 4.3)
  const stuckStep = detail?.steps?.find((s) => s.status === "STUCK");
  const waitingStep = detail?.steps?.find((s) => s.status === "WAITING_DOCS");
  const hasStuck = detail?.status === "STUCK" || Boolean(stuckStep);
  const stuckText = detail?.stuckNote || (stuckStep ? `[${stuckStep.name}] ${stuckStep.stuckNote ?? ""}` : null);
  const hasWaiting = detail?.status === "WAITING_DOCS" || Boolean(waitingStep);
  const waitingText = detail?.waitNote || (waitingStep ? `[${waitingStep.name}] ${waitingStep.waitNote ?? ""}` : null);

  return (
    <Sheet open={!!taskId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        hideClose
        className="flex flex-col overflow-hidden bg-white dark:bg-zinc-950 p-0 md:w-[700px] md:max-w-[95vw]"
      >
        {/* Task 4.5: Tách sự kiện vuốt đóng vào Handle Bar mobile */}
        {isMobile && (
          <div
            onTouchStart={(e) => {
              dragStartY.current = e.touches[0].clientY;
            }}
            onTouchEnd={(e) => {
              if (dragStartY.current != null && e.changedTouches[0].clientY - dragStartY.current > 70) {
                onClose();
              }
              dragStartY.current = null;
            }}
            className="flex h-5 w-full cursor-grab items-center justify-center pt-2 active:cursor-grabbing"
          >
            <div className="h-1.5 w-12 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          </div>
        )}

        {/* Header Drawer cố định, không gắn touch swipe */}
        <div className="shrink-0 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 pb-3 pt-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SheetTitle className="font-bold text-base md:text-lg text-zinc-900 dark:text-zinc-100">
                Chi tiết công việc
              </SheetTitle>
              {detail?.type && (
                <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                  {detail.type}
                </span>
              )}
            </div>
            <SheetClose
              onClick={onClose}
              className="rounded-md p-1.5 text-zinc-400 hover:text-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="h-5 w-5" />
              <span className="sr-only">Đóng</span>
            </SheetClose>
          </div>

          {/* Task 4.4: Tab Switcher (Nội dung vs Nhật ký hoạt động) */}
          {detail && (
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                aria-pressed={activeTab === "main"}
                onClick={() => setActiveTab("main")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  activeTab === "main"
                    ? "bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                )}
              >
                <FileText className="h-3.5 w-3.5" /> Thông tin & Tiến độ
              </button>
              <button
                type="button"
                aria-pressed={activeTab === "history"}
                onClick={() => setActiveTab("history")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  activeTab === "history"
                    ? "bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                )}
              >
                <History className="h-3.5 w-3.5" /> Lịch sử thao tác
              </button>
            </div>
          )}
        </div>

        {/* Body Drawer cuộn */}
        <div className="flex-1 overflow-y-auto p-5">
          {!detail && error && (
            <div className="text-sm text-red-600 dark:text-red-400">
              {error}
              <button onClick={() => taskId && load(taskId)} className="ml-2 underline">
                Thử lại
              </button>
            </div>
          )}

          {!detail && !error && (
            <div className="space-y-3">
              <div className="h-9 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
              <div className="h-9 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
              <div className="h-24 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
            </div>
          )}

          {detail && activeTab === "main" && (
            <div className="space-y-6">
              {((detail.status === "STUCK" && detail.stuckNote) ||
                (detail.status === "WAITING_DOCS" && detail.waitNote) ||
                (detail.status === "TODO" && detail.revertReason)) && (
                <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-zinc-800">
                  <p className="font-semibold">{detail.status === "STUCK" ? "Vướng mắc đang mở"
                    : detail.status === "WAITING_DOCS" ? "Đang chờ chứng từ" : "Yêu cầu làm lại"}</p>
                  <p className="whitespace-pre-wrap break-words">{detail.status === "STUCK" ? detail.stuckNote
                    : detail.status === "WAITING_DOCS" ? detail.waitNote : detail.revertReason}</p>
                </div>
              )}
              {/* Task 4.3: Thanh tiến độ tổng quan (Progress Summary) */}
              <div className="rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="text-zinc-600 dark:text-zinc-400">
                    Tiến độ hoàn thành {isParent ? "các bước SOP" : "nhiệm vụ"}
                  </span>
                  <span className="num font-bold text-zinc-900 dark:text-zinc-100">
                    {isParent
                      ? `${doneSteps}/${totalSteps} bước (${progressPercent}%)`
                      : `${progressPercent}%`}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                  <div
                    className={cn(
                      "h-full transition-all duration-300",
                      progressPercent === 100
                        ? "bg-emerald-500"
                        : progressPercent >= 50
                        ? "bg-brand-500"
                        : progressPercent > 0
                        ? "bg-amber-500"
                        : "bg-zinc-300 dark:bg-zinc-700"
                    )}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {/* Task 4.3: Banner cảnh báo trực quan nếu có vướng mắc / chờ chứng từ */}
              {hasStuck && (
                <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50/80 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500 mt-0.5" />
                  <div className="flex-1 space-y-0.5">
                    <div className="font-bold">Đầu việc đang bị vướng mắc (STUCK)</div>
                    <div className="text-rose-700 dark:text-rose-300">
                      {stuckText || "Đang có điểm nghẽn chưa được tháo gỡ. Vui lòng kiểm tra và xử lý."}
                    </div>
                  </div>
                </div>
              )}

              {hasWaiting && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/80 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-200">
                  <Clock className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
                  <div className="flex-1 space-y-0.5">
                    <div className="font-bold">Chờ bổ sung chứng từ (WAITING_DOCS)</div>
                    <div className="text-amber-700 dark:text-amber-300">
                      {waitingText || "Đang chờ khách hàng gửi bổ sung hóa đơn/chứng từ."}
                    </div>
                  </div>
                </div>
              )}

              {/* Trạng thái công việc */}
              <div className="rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/60 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-wide text-zinc-500 font-semibold">Trạng thái</span>
                  <TaskStatusSelect
                    taskId={detail.id}
                    value={detail.status}
                    taskType={detail.type}
                    requiresReview={detail.requiresReview}
                    statusIsAutomatic={statusIsAutomatic}
                    onChanged={async () => {
                      await load(detail.id);
                      onChanged();
                    }}
                  />
                </div>
                {statusIsAutomatic && (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 mt-1 bg-zinc-100/80 dark:bg-zinc-800/80 px-2.5 py-1.5 rounded-lg border border-zinc-200/50 dark:border-zinc-700/50">
                    <Lock className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                    <span>Trạng thái tự động tổng hợp từ các bước con.</span>
                  </p>
                )}
              </div>

              {/* Khách hàng cố định; chỉ cập nhật thông tin và phân công công việc. */}
              {canManage ? (
                <form onSubmit={handleUpdate} className="space-y-3.5">
                  <label className="block text-xs font-medium text-zinc-500">
                    Tiêu đề *
                    {isParent ? (
                      <div className="mt-0.5 flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100/60 dark:bg-zinc-800/60 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100">
                        <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        {detail.title}
                        <input type="hidden" name="title" value={detail.title} />
                      </div>
                    ) : (
                      <input name="title" defaultValue={detail.title} required className={inputCls} />
                    )}
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="text-xs font-medium text-zinc-500">
                      Kỳ kê khai
                      {isParent ? (
                        <div className="num mt-0.5 flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100/60 dark:bg-zinc-800/60 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 font-medium">
                          <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                          {detail.period ?? "—"}
                          <input type="hidden" name="period" value={detail.period ?? ""} />
                        </div>
                      ) : (
                        <input
                          name="period"
                          defaultValue={detail.period ?? ""}
                          placeholder="2026-06 / 2026-Q2"
                          className={inputCls}
                        />
                      )}
                    </label>

                    <label className="text-xs font-medium text-zinc-500">
                      Hạn chót
                      <input
                        type="date"
                        name="dueAt"
                        defaultValue={toDateInput(detail.dueAt)}
                        className={inputCls}
                      />
                    </label>

                    <label className="text-xs font-medium text-zinc-500">
                      Khách hàng
                      <input
                        readOnly
                        value={customerLabel}
                        title={customerLabel}
                        className={cn(inputCls, "bg-zinc-100/60")}
                      />
                    </label>

                    {/* Task 4.1: ComboSelect Người quản lý */}
                    <div className="text-xs font-medium text-zinc-500">
                      <span>Người quản lý</span>
                      <div className="mt-0.5">
                        <ComboSelect
                          key={`mgr-${detail.id}-${mgr}`}
                          name="managerId"
                          defaultValue={mgr}
                          options={managerOpts.map((u) => ({ id: u.id, label: u.name }))}
                          placeholder="— Chọn quản lý —"
                          searchPlaceholder="Tìm người quản lý…"
                          emptyLabel="— Bỏ chọn —"
                          onChange={(id) => {
                            setMgr(id);
                            setAsg("");
                          }}
                          className="h-9 rounded-lg"
                        />
                      </div>
                    </div>

                    {/* Task 4.1: ComboSelect Phụ trách */}
                    <div className="text-xs font-medium text-zinc-500 sm:col-span-2">
                      <span>Phụ trách</span>
                      <div className="mt-0.5">
                        <ComboSelect
                          key={`asg-${detail.id}-${mgr}-${asg}`}
                          name="assigneeId"
                          defaultValue={asg}
                          options={assigneeOpts.map((u) => ({ id: u.id, label: u.name }))}
                          placeholder={mgr ? "— Chọn phụ trách —" : "Chọn quản lý trước"}
                          searchPlaceholder="Tìm nhân sự phụ trách…"
                          emptyLabel="— Bỏ chọn —"
                          onChange={(id) => setAsg(id)}
                          className="h-9 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-zinc-500">
                    Người thực hiện được gán theo từng đầu việc ở danh sách các bước bên dưới.
                  </p>

                  <label className="block text-xs font-medium text-zinc-500">
                    Ghi chú
                    <textarea
                      name="note"
                      rows={2}
                      defaultValue={detail.note ?? ""}
                      className="mt-0.5 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={pending}
                    className="w-full rounded-lg bg-brand-500 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50 transition-colors "
                  >
                    Lưu thay đổi
                  </button>
                </form>
              ) : (
                <div className="space-y-3">
                  <dl className="grid grid-cols-1 gap-x-3 gap-y-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 p-3.5 text-sm sm:grid-cols-2 border border-zinc-200/80 dark:border-zinc-800">
                    <div className="col-span-2">
                      <dt className="text-[11px] uppercase font-semibold text-zinc-500">Tiêu đề</dt>
                      <dd className="text-zinc-900 dark:text-zinc-100 font-medium">{detail.title}</dd>
                    </div>
                    {[
                      ["Kỳ", detail.period],
                      ["Hạn chót", detail.dueAt ? formatDate(detail.dueAt) : null],
                      ["Khách hàng", detail.customerName ? (detail.customerFileCode ? `[${detail.customerFileCode}] ${detail.customerName}` : detail.customerName) : null],
                      ["Quản lý", staff.find((u) => u.id === mgr)?.name ?? null],
                      ["Phụ trách", staff.find((u) => u.id === asg)?.name ?? null],
                      ["Ghi chú", detail.note],
                    ].map(([k, v]) => (
                      <div key={k as string}>
                        <dt className="text-[11px] uppercase font-semibold text-zinc-500">{k}</dt>
                        <dd className="text-zinc-900 dark:text-zinc-100">{v || "—"}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}



              {/* Danh sách các bước theo Giai đoạn (WorkBoard compact) */}
              <div>
                <h3 className="mb-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {isParent ? "Các bước theo giai đoạn (SOP)" : "Việc con trực thuộc"}
                </h3>
                <p className="mb-2 text-xs text-zinc-500">
                  {isParent
                    ? "Tự sinh theo quy trình kế toán thuế, làm tuần tự theo 3 giai đoạn. Tương tác và gán người làm trực tiếp."
                    : "Các đầu việc con độc lập; phụ trách gán Người thực hiện từng việc."}
                </p>
                <WorkBoard
                  tasks={detail.steps ?? []}
                  compact
                  teamStaff={executorCandidates(detail.assigneeId ?? detail.managerId, staff)}
                  meId={currentUserId}
                  parentTaskId={detail.id}
                  canQuickAssign={canManage || currentUserId === detail.managerId || currentUserId === detail.assigneeId}
                  quickAssignStaff={executorCandidates(detail.assigneeId ?? detail.managerId, staff)}
                  onChanged={() => {
                    load(detail.id);
                    onChanged();
                  }}
                />
              </div>

              <TaskDeliverablesSection taskId={detail.id} dossier={detail.dossier} onChanged={async () => {
                await load(detail.id);
                onChanged();
              }} />

              {/* Bình luận & trao đổi nội bộ */}
              <div>
                <h3 className="mb-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Trao đổi nội bộ</h3>
                <ul className="mb-2 space-y-2">
                  {detail.comments.map((cm) => (
                    <li
                      key={cm.id}
                      className="rounded-lg border border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 p-2.5 text-sm"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {cm.user?.name ?? "Thành viên"}
                        </span>
                        <span className="text-xs text-zinc-400">{formatDate(cm.createdAt)}</span>
                      </div>
                      <div className="mt-1 text-zinc-700 dark:text-zinc-300">{cm.body}</div>
                    </li>
                  ))}
                  {detail.comments.length === 0 && (
                    <li className="text-xs text-zinc-400 italic">Chưa có trao đổi nội bộ.</li>
                  )}
                </ul>

                <form onSubmit={handleAddComment} className="flex gap-2">
                  <input
                    name="body"
                    required
                    placeholder="Viết trao đổi nội bộ…"
                    className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    disabled={pending}
                    className="rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
                  >
                    Gửi
                  </button>
                </form>
              </div>

              {/* Chân drawer: Mở trang đầy đủ & Xóa công việc */}
              <div className="flex items-center justify-between border-t border-zinc-100 dark:border-zinc-800 pt-4">
                <a
                  href={`/tasks/${detail.id}`}
                  className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                >
                  Mở trang đầy đủ →
                </a>
                {detail.canDelete && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={pending}
                    className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="h-4 w-4" /> Xóa công việc
                  </button>
                )}
              </div>
            </div>
          )}

          {detail && activeTab === "history" && (
            <div className="space-y-4">
              <TaskActivityHistory events={detail.activity ?? []} variant="drawer"
                stepNames={Object.fromEntries((detail.steps ?? []).map((step) => [step.id, step.name ?? step.title ?? step.code]))} />
              {!detail.activity?.length && Boolean(detail.reverts?.length) && (
                <section className="rounded-lg border border-brand-200 p-4">
                  <h3 className="text-sm font-semibold">Hoàn tác trước đây</h3>
                  <ul className="mt-2 space-y-2 text-sm">
                    {detail.reverts?.map((entry) => <li key={entry.id} className="border-l-2 border-brand-200 pl-3">
                      <time dateTime={entry.revertedAt} className="text-xs text-zinc-500">{formatDate(entry.revertedAt)}</time>
                      <p className="break-words text-zinc-700">{entry.revertReason}</p>
                    </li>)}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
