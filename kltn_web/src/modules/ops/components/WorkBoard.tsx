"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Lock,
  Play,
  Pause,
  Check,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  MoreHorizontal,
  FileText,
  FileClock,
  X,
  Paperclip,
} from "lucide-react";
import type { TaskStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import {
  startTaskAction,
  completeTaskAction,
  waitForDocsAction,
  docsReceivedAction,
  markStuckAction,
  pauseTaskAction,
  resumeTaskAction,
  resolveStuckAction,
} from "../actions";
import { assignExecutor, assignAllSteps } from "@/modules/tasks/actions";
import { toast } from "sonner";
import { compareSopTasks } from "../sort-util";
import { SubmitReviewModal } from "./SubmitReviewModal";
import { QcReviewButton } from "./QcReviewButton";
import { RevertTaskButton } from "./RevertTaskButton";
import { isStepComplete } from "../parent-status";
export { compareSopTasks } from "../sort-util";

export type WorkTask = {
  id: string;
  code?: string;
  templateCode?: string | null;
  sortOrder?: number | null;
  createdAt?: string | null;
  name?: string;
  title?: string;
  phase: number;
  status: TaskStatus | string;
  benchmarkHours: number | null;
  actualHours: number | null;
  startedAt: string | null;
  completedAt: string | null;
  dueAt: string | null;
  isLocked?: boolean;
  blockedByGate?: string;
  stuckNote?: string | null;
  resolutionNote?: string | null;
  waitNote?: string | null;
  pausedAt?: string | null;
  pausedSeconds?: number;
  hoursCapped?: boolean;
  customerId?: string | null;
  customerName?: string | null;
  customerCode?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  categoryCode?: string | null;
  period?: string | null;
  canRevert?: boolean;
  canApproveQc?: boolean;
  revertReason?: string | null;
  executorId?: string | null;
  executorName?: string | null;
  canAssignExecutor?: boolean;
  requiresReview?: boolean;
  isGate?: boolean;
  isExtra?: boolean;
};

type TeamOpt = { id: string; name: string };

const PHASE_LABEL: Record<number, string> = {
  1: "GĐ1 · Kế toán sổ sách / Chuẩn bị hồ sơ",
  2: "GĐ2 · Kiểm soát & Rà soát",
  3: "GĐ3 · Kê khai thuế & Bàn giao kết quả",
  4: "GĐ4 · Nghiệm thu & Bàn giao kết quả",
};

const PHASE_COLOR: Record<number, string> = {
  1: "bg-[#EEEDFE] text-[#3C3489] dark:bg-purple-950/40 dark:text-purple-300",
  2: "bg-[#E1F5EE] text-[#085041] dark:bg-emerald-950/40 dark:text-emerald-300",
  3: "bg-[#FAEEDA] text-[#633806] dark:bg-amber-950/40 dark:text-amber-300",
  4: "bg-[#EBF5FB] text-[#1B4F72] dark:bg-sky-950/40 dark:text-sky-300",
};

const isDone = (s: TaskStatus | string) => s === "DONE" || s === "SUBMITTED" || s === "DELIVERED";
const fmtH = (h: number | null) => (h == null ? "" : `${h}h`);

const fmtDT = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}`;
};

/// Đồng hồ chạy thời gian thực từ startedAt, đã trừ pausedSeconds và dừng khi pausedAt
export function LiveTimer({
  startedAt,
  pausedSeconds = 0,
  pausedAt = null,
}: {
  startedAt: string;
  pausedSeconds?: number;
  pausedAt?: string | null;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (pausedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pausedAt]);

  const ref = pausedAt ? new Date(pausedAt).getTime() : now;
  const s = Math.max(0, Math.floor((ref - new Date(startedAt).getTime()) / 1000 - (pausedSeconds || 0)));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");

  return (
    <span
      suppressHydrationWarning
      className={cn(
        "inline-flex items-center gap-1 font-mono text-[11px] px-1.5 py-0.5 rounded border",
        pausedAt
          ? "border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 text-zinc-500 dark:text-zinc-400 font-medium"
          : "border-orange-200 dark:border-orange-900/60 bg-orange-50/80 dark:bg-orange-950/30 text-orange-600 dark:text-orange-400 font-semibold"
      )}
    >
      <Clock className="h-3 w-3 shrink-0" />
      <span suppressHydrationWarning>{hh}:{mm}:{ss}</span>
    </span>
  );
}

/// Gán người thực hiện theo từng đầu mục
function ExecutorControl({
  t,
  teamStaff,
  meId,
  pending,
  refresh,
  onPicked,
}: {
  t: WorkTask;
  teamStaff?: TeamOpt[];
  meId?: string;
  pending: boolean;
  refresh: () => void;
  onPicked?: (id: string | null, name: string | null) => void;
}) {
  const [, startTransition] = useTransition();
  const canPick = !!t.canAssignExecutor && !!teamStaff?.length;
  const inTeam = !!meId && !!teamStaff?.some((s) => s.id === meId);

  if (!canPick && !inTeam && !t.executorName) return null;

  if (canPick) {
    const opts =
      t.executorId && !teamStaff!.some((s) => s.id === t.executorId)
        ? [{ id: t.executorId, name: t.executorName ?? "(ngoài nhóm)" }, ...teamStaff!]
        : teamStaff!;

    return (
      <div className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
        <span>Người TH:</span>
        <select
          value={t.executorId ?? ""}
          disabled={pending}
          onChange={(e) => {
            const v = e.target.value || null;
            const name = v ? opts.find((u) => u.id === v)?.name ?? null : null;
            startTransition(async () => {
              const res = await assignExecutor(t.id, v);
              if (res.ok) {
                toast.success("Đã gán người thực hiện");
                onPicked?.(v, name);
                refresh();
              } else {
                toast.error(res.error || "Không thể gán");
              }
            });
          }}
          className="h-6 max-w-[150px] rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1 text-[11px] text-zinc-800 dark:text-zinc-200"
        >
          <option value="">— Chưa giao —</option>
          {opts.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
      <span>
        Người TH: <span className="font-medium text-zinc-800 dark:text-zinc-200">{t.executorName ?? "Chưa giao"}</span>
      </span>
    </div>
  );
}

/// Nút Tháo gỡ vướng mắc kèm popup nhập hướng xử lý
function ResolveStuckButton({
  taskId,
  refresh,
  pending,
}: {
  taskId: string;
  refresh: () => void;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [resolution, setResolution] = useState("");
  const [, startTransition] = useTransition();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 cursor-pointer transition-colors"
      >
        Tháo gỡ / Tiếp tục
      </button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <input
        value={resolution}
        onChange={(e) => setResolution(e.target.value)}
        autoFocus
        placeholder="Hướng xử lý / giải pháp…"
        className="h-7 w-48 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 text-xs text-zinc-900 dark:text-zinc-100"
      />
      <button
        type="button"
        disabled={pending || !resolution.trim()}
        onClick={() => {
          startTransition(async () => {
            const res = await resolveStuckAction(taskId, resolution.trim());
            if (res.success) {
              toast.success("Đã tháo gỡ vướng mắc và tiếp tục thực hiện");
              setOpen(false);
              setResolution("");
              refresh();
            } else {
              toast.error(res.error || "Không thể tháo gỡ vướng mắc");
            }
          });
        }}
        className="rounded-md bg-emerald-600 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50 transition-colors"
      >
        Xác nhận
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="text-xs text-zinc-400 hover:text-zinc-600 cursor-pointer p-1"
      >
        ✕
      </button>
    </div>
  );
}

/// Menu thao tác phụ của đầu việc, giữ nút trạng thái chính ổn định trên một vị trí
type TaskDialogMode = "waiting-docs" | "stuck" | null;

const taskMenuItem = "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold outline-none transition-colors data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

function TaskMoreMenu({
  taskId,
  taskCode,
  taskName,
  refresh,
  pending,
  allowWaitDocs,
  allowComplete,
}: {
  taskId: string;
  taskCode?: string | null;
  taskName?: string | null;
  refresh: () => void;
  pending: boolean;
  allowWaitDocs: boolean;
  allowComplete: boolean;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dialogMode, setDialogMode] = useState<TaskDialogMode>(null);
  const [note, setNote] = useState("");
  const [menuPending, startMenuTransition] = useTransition();
  const busy = pending || menuPending;

  const submitDialog = () => {
    const normalizedNote = note.trim();
    if (busy || !normalizedNote || !dialogMode) return;

    startMenuTransition(async () => {
      try {
        const res = dialogMode === "waiting-docs"
          ? await waitForDocsAction(taskId, normalizedNote)
          : await markStuckAction(taskId, normalizedNote);
        if (res.success) {
          toast.success(dialogMode === "waiting-docs" ? "Đã chuyển sang Chờ tài liệu" : "Đã báo vướng mắc");
          setDialogMode(null); setNote(""); refresh();
        } else toast.error(res.error || "Không thể cập nhật trạng thái");
      } catch { toast.error("Không thể lưu. Nội dung đã nhập được giữ lại, vui lòng thử lại."); }
    });
  };

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          ref={triggerRef}
          disabled={busy}
          aria-label="Thao tác khác"
          title="Thao tác khác"
          className="inline-flex h-7 w-8 cursor-pointer items-center justify-center rounded-md border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:active:bg-zinc-700 transition-colors"
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            collisionPadding={8}
            hideWhenDetached
            onCloseAutoFocus={event => { if (dialogMode) event.preventDefault(); }}
            className="z-[100] max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 max-w-[calc(100vw-1rem)] space-y-1 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5 dark:border-zinc-700 dark:bg-zinc-900 dark:ring-white/10"
          >
            <DropdownMenu.Item asChild className={cn(taskMenuItem, "text-brand-700 data-[highlighted]:bg-brand-50 dark:text-brand-300 dark:data-[highlighted]:bg-brand-950/40")}>
              <Link href={`/tasks/${encodeURIComponent(taskId)}`} prefetch={false}>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                Xem chi tiết
              </Link>
            </DropdownMenu.Item>

            {allowWaitDocs && (
              <DropdownMenu.Item
                onSelect={() => setDialogMode("waiting-docs")}
                className={cn(taskMenuItem, "text-amber-700 data-[highlighted]:bg-amber-50 dark:text-amber-400 dark:data-[highlighted]:bg-amber-950/40")}
              >
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300">
                  <FileClock className="h-3.5 w-3.5" />
                </div>
                <div>
                  <div>Chờ tài liệu KH</div>
                  <div className="text-[10px] font-normal text-zinc-500 dark:text-zinc-400">Tạm ngưng chờ hồ sơ</div>
                </div>
              </DropdownMenu.Item>
            )}

            <DropdownMenu.Item
              onSelect={() => setDialogMode("stuck")}
              className={cn(taskMenuItem, "text-red-600 data-[highlighted]:bg-red-50 dark:text-red-400 dark:data-[highlighted]:bg-red-950/40")}
            >
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-red-100 text-red-600 dark:bg-red-900/60 dark:text-red-300">
                <AlertTriangle className="h-3.5 w-3.5" />
              </div>
              <div>
                <div>Báo vướng mắc</div>
                <div className="text-[10px] font-normal text-zinc-500 dark:text-zinc-400">Gặp khó khăn/tắc nghẽn</div>
              </div>
            </DropdownMenu.Item>

            {allowComplete && (
              <DropdownMenu.Item
                disabled={busy}
                onSelect={() => {
                  startMenuTransition(async () => {
                    const res = await completeTaskAction(taskId);
                    if (res.success) {
                      toast.success("Đã hoàn thành bước việc");
                      refresh();
                    } else {
                      toast.error(res.error || "Không thể hoàn thành");
                    }
                  });
                }}
                className={cn(
                  taskMenuItem,
                  "text-emerald-700 data-[highlighted]:bg-emerald-50 dark:text-emerald-300 dark:data-[highlighted]:bg-emerald-950/40"
                )}
              >
                <div
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
                    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300"
                  )}
                >
                  <Check className="h-3.5 w-3.5" />
                </div>
                <div>
                  <div>Hoàn thành bước việc</div>
                  <div className="text-[10px] font-normal text-zinc-500 dark:text-zinc-400">
                    Đánh dấu hoàn tất
                  </div>
                </div>
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {/* Modal Dialog chuyên nghiệp ở giữa màn hình khi chọn Chờ tài liệu hoặc Vướng mắc */}
      <Dialog.Root open={!!dialogMode} onOpenChange={value => { if (!value && !busy) { setDialogMode(null); setNote(""); } }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[1100] bg-black/60 backdrop-blur-xs" />
          <Dialog.Content
            onPointerDownOutside={event => event.preventDefault()}
            onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}
            onCloseAutoFocus={event => { event.preventDefault(); triggerRef.current?.focus(); }}
            className="fixed left-1/2 top-1/2 z-[1101] max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 animate-in fade-in duration-150"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-3">
                {dialogMode === "waiting-docs" ? (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-400">
                    <FileClock className="h-5 w-5" />
                  </div>
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-400">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                )}
                <div>
                  <Dialog.Title className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {dialogMode === "waiting-docs" ? "Chuyển sang Chờ tài liệu khách hàng" : "Báo vướng mắc nghiệp vụ"}
                  </Dialog.Title>
                  <Dialog.Description className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1">
                    {taskCode ? `[${taskCode}] ` : ""}{taskName ?? "Đầu việc"}
                  </Dialog.Description>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                disabled={busy}
                onClick={() => { setDialogMode(null); setNote(""); }}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 cursor-pointer transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="py-4">
              <label className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                {dialogMode === "waiting-docs" ? "Danh sách tài liệu còn thiếu (*)" : "Mô tả chi tiết nguyên nhân vướng mắc (*)"}
              </label>
              <textarea
                aria-label={dialogMode === "waiting-docs" ? "Danh sách tài liệu còn thiếu" : "Mô tả nguyên nhân vướng mắc"}
                disabled={busy}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                autoFocus
                rows={4}
                placeholder={
                  dialogMode === "waiting-docs"
                    ? "Ví dụ: Khách hàng chưa cung cấp sao kê tài khoản ngân hàng tháng 9 và hóa đơn số 00123…"
                    : "Ví dụ: Số dư đầu kỳ tài khoản 112 không khớp với báo cáo năm trước, cần xin lại số liệu cũ…"
                }
                className="w-full rounded-xl border border-zinc-300 bg-white p-3 text-xs text-zinc-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 resize-none transition-all placeholder:text-zinc-400"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="button"
                disabled={busy}
                onClick={() => { setDialogMode(null); setNote(""); }}
                className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:active:bg-zinc-700 cursor-pointer disabled:opacity-50 transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={busy || !note.trim()}
                onClick={submitDialog}
                className={cn(
                  "rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 transition-colors flex items-center gap-1.5",
                  dialogMode === "waiting-docs"
                    ? "bg-amber-600 hover:bg-amber-700 active:bg-amber-800"
                    : "bg-red-600 hover:bg-red-700 active:bg-red-800"
                )}
              >
                {busy ? "Đang xử lý…" : "Xác nhận lưu"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/// Dòng hiển thị 1 đầu việc con SOP
export function TaskRow({
  t,
  isNext,
  onChanged,
  teamStaff,
  meId,
  onExecutorPicked,
}: {
  t: WorkTask;
  isNext?: boolean;
  onChanged?: () => void;
  teamStaff?: TeamOpt[];
  meId?: string;
  onExecutorPicked?: (id: string | null, name: string | null) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [submitReviewOpen, setSubmitReviewOpen] = useState(false);
  const refresh = () => (onChanged ? onChanged() : router.refresh());

  const done = isDone(t.status as TaskStatus);
  const slow = done && t.actualHours != null && t.benchmarkHours != null && t.actualHours > t.benchmarkHours * 1.2;
  const isDirectExecutor = !t.executorId || !meId || t.executorId === meId;

  return (
    <div className={cn("px-3.5 py-2.5 transition-colors", t.isLocked && "opacity-50", isNext && "bg-brand-50/50 dark:bg-brand-950/20")}>
      {/* Hàng 1: Mã bước + Tên bước (không bị che/ép) & Cụm hành động (Timer, Nút thao tác, Menu ...) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        {/* Bên trái: Mã bước + Tên bước đầy đủ */}
        <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
          <span className="num shrink-0 mt-0.5 sm:mt-0 rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
            {t.code ?? t.templateCode ?? "—"}
          </span>
          <div className="min-w-0 flex-1 font-medium text-zinc-900 dark:text-zinc-100 text-sm leading-snug break-words">
            <Link
              href={`/tasks/${encodeURIComponent(t.id)}`}
              prefetch={false}
              className="rounded-sm text-brand-700 underline decoration-brand-300 underline-offset-2 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-brand-300"
            >
              {t.name ?? t.title ?? "Xem chi tiết"}
            </Link>
            {isNext && (
              <span className="ml-1.5 inline-block rounded bg-brand-100 dark:bg-brand-950/60 px-1.5 py-0.5 text-[9px] font-bold text-brand-700 dark:text-brand-300 align-middle">
                TIẾP THEO
              </span>
            )}
          </div>
        </div>

        {/* Bên phải: LiveTimer + Các nút tương tác + TaskMoreMenu */}
        <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-auto">
          {t.status === "IN_PROGRESS" && t.startedAt && (
            <LiveTimer startedAt={t.startedAt} pausedSeconds={t.pausedSeconds} pausedAt={t.pausedAt} />
          )}

          {t.isLocked ? (
            <span title={t.blockedByGate ? `Chờ hoàn thành: ${t.blockedByGate}` : undefined} className="inline-flex items-center gap-1 text-xs text-zinc-400 px-2 py-1">
              <Lock className="h-3.5 w-3.5" />
              Khóa
            </span>
          ) : done ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <Check className="h-3.5 w-3.5" />
                {t.status === "DELIVERED" ? "Đã bàn giao" : t.status === "SUBMITTED" ? "Đã duyệt QC" : t.requiresReview ? "Chờ nộp hồ sơ QC" : "Hoàn thành"}
              </span>
              {t.requiresReview && t.status === "DONE" && isDirectExecutor && (
                <button
                  type="button"
                  onClick={() => setSubmitReviewOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-purple-200 bg-purple-50 px-2 py-1 text-xs font-semibold text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/30 dark:text-purple-300 dark:hover:bg-purple-950/60"
                  title="Đính kèm và nộp hồ sơ QC"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Nộp hồ sơ QC
                </button>
              )}
              {Boolean(t.canRevert) && (
                <RevertTaskButton taskId={t.id} onChanged={refresh} disabled={pending} />
              )}
            </span>
          ) : t.status === "REVIEW" ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-purple-50 dark:bg-purple-950/40 px-2 py-1 text-xs font-semibold text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                <Clock className="h-3.5 w-3.5" />
                Chờ duyệt QC
              </span>
              {Boolean(t.canApproveQc) && (
                <QcReviewButton taskId={t.id} onChanged={refresh} />
              )}
              {Boolean(t.canRevert) && (
                <RevertTaskButton taskId={t.id} onChanged={refresh} disabled={pending} />
              )}
            </span>
          ) : t.status === "STUCK" ? (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-red-50 dark:bg-red-950/40 px-2 py-1 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                <AlertTriangle className="h-3.5 w-3.5" />
                Vướng mắc
              </span>
              <ResolveStuckButton taskId={t.id} refresh={refresh} pending={pending} />
            </div>
          ) : t.status === "WAITING_DOCS" ? (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/40 px-2 py-1 text-xs font-medium text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                <FileClock className="h-3.5 w-3.5" />
                Chờ tài liệu
              </span>
              {(isDirectExecutor || Boolean(t.canRevert) || Boolean(t.canAssignExecutor)) && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    startTransition(async () => {
                      const res = await docsReceivedAction(t.id);
                      if (res.success) {
                        toast.success("Đã nhận đủ tài liệu — tiếp tục làm việc");
                        refresh();
                      } else {
                        toast.error(res.error || "Không thể chuyển trạng thái");
                      }
                    });
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white shadow-2xs cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <Play className="h-3 w-3" />
                  Đủ tài liệu
                </button>
              )}
              {(isDirectExecutor || Boolean(t.canRevert) || Boolean(t.canAssignExecutor)) && (
                <TaskMoreMenu
                  taskId={t.id}
                  taskCode={t.code ?? t.templateCode}
                  taskName={t.name ?? t.title}
                  refresh={refresh}
                  pending={pending}
                  allowWaitDocs={false}
                  allowComplete={false}
                />
              )}
            </div>
          ) : !isDirectExecutor ? (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-1 text-xs font-medium text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700">
                {t.status === "IN_PROGRESS" ? (t.pausedAt ? "Tạm dừng" : "Đang làm") : "Chưa bắt đầu"}
              </span>
              {(Boolean(t.canRevert) || Boolean(t.canAssignExecutor)) && (
                <TaskMoreMenu
                  taskId={t.id}
                  taskCode={t.code ?? t.templateCode}
                  taskName={t.name ?? t.title}
                  refresh={refresh}
                  pending={pending}
                  allowWaitDocs={!t.isExtra && t.phase === 1}
                  allowComplete={false}
                />
              )}
            </div>
          ) : t.status === "IN_PROGRESS" && t.pausedAt ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  startTransition(async () => {
                    const res = await resumeTaskAction(t.id);
                    if (res.success) {
                      toast.success("Tiếp tục làm việc");
                      refresh();
                    } else {
                      toast.error(res.error || "Không thể tiếp tục");
                    }
                  });
                }}
                className="inline-flex items-center justify-center gap-1 rounded-md bg-brand-500 hover:bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white shadow-2xs cursor-pointer disabled:opacity-50 transition-colors"
              >
                <Play className="h-3 w-3" />
                Tiếp tục
              </button>
              <TaskMoreMenu
                taskId={t.id}
                taskCode={t.code ?? t.templateCode}
                taskName={t.name ?? t.title}
                refresh={refresh}
                pending={pending}
                allowWaitDocs={!t.isExtra && t.phase === 1}
                allowComplete
              />
            </div>
          ) : t.status === "IN_PROGRESS" ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  startTransition(async () => {
                    const res = await pauseTaskAction(t.id);
                    if (res.success) {
                      toast.success("Đã tạm dừng");
                      refresh();
                    } else {
                      toast.error(res.error || "Không thể tạm dừng");
                    }
                  });
                }}
                title="Tạm dừng đếm giờ (nghỉ trưa/rời chỗ)"
                className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700/50 px-2 py-1 text-xs font-medium disabled:opacity-50 cursor-pointer transition-colors"
              >
                <Pause className="h-3.5 w-3.5" />
                Tạm dừng
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (t.requiresReview && t.isExtra) {
                    setSubmitReviewOpen(true);
                    return;
                  }
                  startTransition(async () => {
                    const res = await completeTaskAction(t.id);
                    if (res.success) {
                      toast.success(t.requiresReview ? "Đã làm xong — vui lòng nộp hồ sơ QC" : "Đã hoàn thành");
                      if (t.requiresReview) setSubmitReviewOpen(true);
                      refresh();
                    } else {
                      toast.error(res.error || "Không thể hoàn thành");
                    }
                  });
                }}
                className={cn(
                  "inline-flex items-center justify-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-white shadow-2xs cursor-pointer disabled:opacity-50 transition-colors",
                  "bg-emerald-600 hover:bg-emerald-700"
                )}
              >
                <Check className="h-3.5 w-3.5" />
                <span>{t.requiresReview ? "Nộp hồ sơ QC" : "Hoàn thành"}</span>
              </button>
              <TaskMoreMenu
                taskId={t.id}
                taskCode={t.code ?? t.templateCode}
                taskName={t.name ?? t.title}
                refresh={refresh}
                pending={pending}
                allowWaitDocs={!t.isExtra && t.phase === 1}
                allowComplete={false}
              />
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  startTransition(async () => {
                    const res = await startTaskAction(t.id);
                    if (res.success) {
                      toast.success("Đã bắt đầu");
                      refresh();
                    } else {
                      toast.error(res.error || "Không thể bắt đầu");
                    }
                  });
                }}
                className="inline-flex items-center justify-center gap-1 rounded-md bg-brand-500 hover:bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white shadow-2xs cursor-pointer disabled:opacity-50 transition-colors"
              >
                <Play className="h-3 w-3" />
                Bắt đầu
              </button>
              <TaskMoreMenu
                taskId={t.id}
                taskCode={t.code ?? t.templateCode}
                taskName={t.name ?? t.title}
                refresh={refresh}
                pending={pending}
                allowWaitDocs={!t.isExtra && t.phase === 1}
                allowComplete={false}
              />
            </div>
          )}
        </div>
      </div>

      {/* Hàng 2: Thông tin phụ (thời gian chuẩn/thực/BĐ/KT) + Người thực hiện */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400 pl-0 sm:pl-7">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {t.benchmarkHours != null && <span>chuẩn ~{fmtH(t.benchmarkHours)}</span>}
          {done && t.actualHours != null && (
            <span>
              · thực {fmtH(t.actualHours)}{" "}
              {slow ? (
                <span className="text-red-600 font-medium">· chậm hơn chuẩn</span>
              ) : (
                <span className="text-emerald-600 font-medium">· đúng chuẩn</span>
              )}
            </span>
          )}
          {done && t.hoursCapped && (
            <span className="text-orange-600 font-medium">· ⚠ vượt trần (cần rà soát)</span>
          )}
          {(t.startedAt || t.completedAt) && (
            <span className="num text-zinc-500 dark:text-zinc-400">
              · {t.startedAt && <>BĐ: {fmtDT(t.startedAt)}</>}
              {t.startedAt && t.completedAt && " → "}
              {t.completedAt && <>KT: {fmtDT(t.completedAt)}</>}
            </span>
          )}
        </div>

        <div className="shrink-0">
          <ExecutorControl
            t={t}
            teamStaff={teamStaff}
            meId={meId}
            pending={pending}
            refresh={refresh}
            onPicked={onExecutorPicked}
          />
        </div>
      </div>

      {/* Hàng 3: Cảnh báo / Vướng mắc / Chờ tài liệu (chỉ hiện khi có dữ liệu) */}
      {(t.revertReason || t.stuckNote || t.resolutionNote || (t.status === "WAITING_DOCS" && t.waitNote)) && (
        <div className="mt-1 space-y-0.5 pl-0 sm:pl-7 text-[11px]">
          {t.revertReason && <div className="text-orange-600">↩ Yêu cầu làm lại: {t.revertReason}</div>}
          {t.stuckNote && <div className="text-red-600">⚠ Vướng mắc: {t.stuckNote}</div>}
          {t.resolutionNote && <div className="text-emerald-600">✓ Hướng xử lý: {t.resolutionNote}</div>}
          {t.status === "WAITING_DOCS" && t.waitNote && (
            <div className="text-amber-600">⏳ Chờ tài liệu: {t.waitNote}</div>
          )}
        </div>
      )}
      {submitReviewOpen && (
        <SubmitReviewModal
          taskId={t.id}
          taskTitle={t.name ?? t.title ?? "Công việc"}
          onClose={() => setSubmitReviewOpen(false)}
          onSubmitted={() => { setSubmitReviewOpen(false); refresh(); }}
        />
      )}
    </div>
  );
}

/// Thanh Giao việc nhanh cho toàn bộ bước con chưa xong
function QuickAssignBar({
  parentTaskId,
  staff,
  onAssigned,
}: {
  parentTaskId: string;
  staff: TeamOpt[];
  onAssigned?: (id: string, name: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 dark:border-brand-900 bg-brand-50/50 dark:bg-brand-950/20 px-3 py-2 text-xs">
      <span className="font-semibold text-brand-700 dark:text-brand-300">⚡ Giao việc nhanh</span>
      <span className="text-zinc-500 dark:text-zinc-400">(gán 1 người cho toàn bộ bước chưa xong):</span>
      <select
        value=""
        disabled={pending}
        onChange={(e) => {
          const v = e.target.value;
          if (v) {
            const name = staff.find((u) => u.id === v)?.name ?? null;
            startTransition(async () => {
              const res = await assignAllSteps(parentTaskId, v);
              if (res.ok) {
                toast.success("Đã giao toàn bộ đầu việc chưa xong");
                if (name) onAssigned?.(v, name);
                router.refresh();
              } else {
                toast.error(res.error || "Không thể giao việc");
              }
            });
          }
        }}
        className="h-7 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 text-xs text-zinc-800 dark:text-zinc-200"
      >
        <option value="">— Chọn người thực hiện —</option>
        {staff.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function WorkBoard({
  tasks,
  onChanged,
  compact,
  collapsePhasesByDefault = false,
  teamStaff,
  meId,
  parentTaskId,
  canQuickAssign,
  quickAssignStaff,
  extraLabel = "Việc giao thêm",
}: {
  tasks: WorkTask[];
  onChanged?: () => void;
  compact?: boolean;
  collapsePhasesByDefault?: boolean;
  teamStaff?: TeamOpt[];
  meId?: string;
  parentTaskId?: string;
  canQuickAssign?: boolean;
  quickAssignStaff?: TeamOpt[];
  extraLabel?: string;
}) {

  // Gom nhóm theo Khách hàng ➔ Gói dịch vụ (category) ➔ Kỳ
  const byGroup = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      customerCode?: string;
      categoryId: string;
      categoryName: string;
      categoryCode?: string;
      period: string;
      tasks: WorkTask[];
    }
  >();

  for (const t of tasks) {
    const custId = t.customerId || "INTERNAL";
    const catId = t.categoryId || (t.categoryCode === "SU_VU" ? "SU_VU" : "CAT");
    const per = t.period || "";
    const key = `${custId}__${catId}__${per}`;

    const g = byGroup.get(key) ?? {
      customerId: custId,
      customerName: t.customerName ?? (t.customerId ? "Khách hàng" : "Nội bộ"),
      customerCode: t.customerCode ?? (t.customerId ? undefined : "NB"),
      categoryId: catId,
      categoryName: t.categoryName ?? (t.customerId ? "Dịch vụ" : "Việc sự vụ"),
      categoryCode: t.categoryCode ?? undefined,
      period: per,
      tasks: [],
    };
    g.tasks.push(t);
    byGroup.set(key, g);
  }

  const groups = [...byGroup.entries()];

  const serverSig = tasks.map((t) => `${t.id}:${t.executorId ?? ""}`).join("|");
  const [ovr, setOvr] = useState<Record<string, { id: string | null; name: string | null }>>({});
  const sigRef = useRef(serverSig);
  useEffect(() => {
    if (sigRef.current !== serverSig) {
      sigRef.current = serverSig;
      setOvr({});
    }
  }, [serverSig]);

  const apply = (t: WorkTask): WorkTask => {
    const o = ovr[t.id];
    return o ? { ...t, executorId: o.id, executorName: o.name } : t;
  };

  const [phaseCollapse, setPhaseCollapse] = useState(() => {
    const initial = new Map<string, boolean>();
    if (collapsePhasesByDefault) return initial;

    // Thu gọn giai đoạn đã hoàn tất khi mở chi tiết công việc.
    for (const [gid, g] of byGroup) {
      const phases = [...new Set(g.tasks.filter((t) => !t.isExtra).map((t) => t.phase ?? 1))];
      for (const p of phases) {
        const items = g.tasks.filter((t) => (t.phase ?? 1) === p && !t.isExtra);
        if (items.length && items.every(isStepComplete)) {
          initial.set(`${gid}::${p}`, true);
        }
      }
    }
    return initial;
  });

  if (!groups.length) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 p-8 text-center text-sm text-zinc-500">
        {compact ? "Chưa có bước nào được sinh." : "Chưa có đầu việc nào được giao."}
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>

      {parentTaskId && canQuickAssign && quickAssignStaff?.length ? (
        <QuickAssignBar
          parentTaskId={parentTaskId}
          staff={quickAssignStaff}
          onAssigned={(id, name) =>
            setOvr((prev) => {
              const next = { ...prev };
              for (const t of tasks) if (!isDone(t.status as TaskStatus)) next[t.id] = { id, name };
              return next;
            })
          }
        />
      ) : null}

      {groups.map(([gid, g]) => {
        const phases = [...new Set(g.tasks.filter((t) => !t.isExtra).map((t) => t.phase ?? 1))].sort((a, b) => a - b);
        const totalItems = g.tasks.length;
        const totalDone = g.tasks.filter(isStepComplete).length;

        return (
          <div
            key={gid}
            className={cn(
              "overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900",
              compact ? "rounded-lg" : "rounded-lg "
            )}
          >
            {!compact && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{g.customerName}</span>
                  {g.customerCode && (
                    <span className="rounded bg-zinc-200 dark:bg-zinc-700 px-1.5 py-0.5 text-[10px] font-mono text-zinc-700 dark:text-zinc-300">
                      {g.customerCode}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center rounded-md bg-brand-50 dark:bg-brand-950/40 px-2 py-0.5 text-xs font-semibold text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
                    {g.categoryName}
                  </span>
                  {g.period && (
                    <span className="num text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      Kỳ {g.period}
                    </span>
                  )}
                  <span className="text-xs text-zinc-400 dark:text-zinc-500 font-mono">
                    ({totalDone}/{totalItems})
                  </span>
                </div>
              </div>
            )}

            {phases.map((p) => {
              const items = g.tasks
                .filter((t) => (t.phase ?? 1) === p && !t.isExtra)
                .sort(compareSopTasks);
              if (!items.length) return null;
              const nextId = items.find((t) => t.status === "TODO" && !t.isLocked)?.id ?? null;
              const waitingDocs = items.some((t) => t.status === "WAITING_DOCS");
              const key = `${gid}::${p}`;
              const isCollapsed = phaseCollapse.get(key) ?? collapsePhasesByDefault;
              const doneCount = items.filter(isStepComplete).length;
              const phaseLabel = PHASE_LABEL[p] ?? `Giai đoạn ${p}`;
              const phaseColor = PHASE_COLOR[p] ?? "bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300";
              const isPhaseLocked = items.length > 0 && items.every((t) => t.isLocked);

              return (
                <div key={p}>
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => setPhaseCollapse((prev) => new Map(prev).set(key, !isCollapsed))}
                    className={cn(
                      "flex w-full items-center gap-1.5 px-4 py-1.5 text-left text-[11px] font-bold transition-opacity hover:opacity-90",
                      phaseColor
                    )}
                  >
                    {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    <span>{phaseLabel}</span>
                    {isPhaseLocked && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded bg-amber-200/60 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                        <Lock className="h-3 w-3" /> Đang khóa
                      </span>
                    )}
                    <span className="ml-auto font-normal opacity-80">
                      {doneCount}/{items.length} hoàn thành
                    </span>
                  </button>

                  {!isCollapsed && (
                    <>
                      {isPhaseLocked && (
                        <div className="border-b border-amber-200/60 dark:border-amber-900/40 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-1.5 text-[11px] text-amber-800 dark:text-amber-400 flex items-center gap-1.5 font-medium">
                          <Lock className="h-3.5 w-3.5 shrink-0" />
                          Giai đoạn này đang tạm khóa vì bước Cửa khóa (Gate) của giai đoạn trước chưa hoàn thành.
                        </div>
                      )}
                      {waitingDocs && (
                        <div className="border-b border-amber-100 dark:border-amber-900/40 bg-amber-50/60 dark:bg-amber-950/20 px-4 py-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                          ⏳ Đang chờ tài liệu — các bước khác trong giai đoạn có thể làm song song. Khi đủ chứng từ bấm “Đủ tài liệu”.
                        </div>
                      )}
                      <div className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                        {items.map((t) => (
                          <TaskRow
                            key={t.id}
                            t={apply(t)}
                            isNext={t.id === nextId}
                            onChanged={onChanged}
                            teamStaff={teamStaff}
                            meId={meId}
                            onExecutorPicked={(id, name) => setOvr((prev) => ({ ...prev, [t.id]: { id, name } }))}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}

            {(() => {
              const extra = g.tasks.filter((t) => t.isExtra).sort(compareSopTasks);
              if (!extra.length) return null;
              const sectionLabel =
                g.categoryCode === "SU_VU" || g.categoryName === "Việc sự vụ" || !g.customerCode || g.customerName === "Nội bộ"
                  ? "Đầu việc sự vụ"
                  : extraLabel;
              return (
                <div>
                  <div className="bg-violet-50 dark:bg-violet-950/40 px-4 py-1.5 text-[11px] font-bold text-violet-700 dark:text-violet-300">
                    {sectionLabel} <span className="font-normal opacity-80">({extra.length})</span>
                  </div>
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                    {extra.map((t) => (
                      <TaskRow
                        key={t.id}
                        t={apply(t)}
                        isNext={false}
                        onChanged={onChanged}
                        teamStaff={teamStaff}
                        meId={meId}
                        onExecutorPicked={(id, name) => setOvr((prev) => ({ ...prev, [t.id]: { id, name } }))}
                      />
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        );
      })}
    </div>
  );
}
