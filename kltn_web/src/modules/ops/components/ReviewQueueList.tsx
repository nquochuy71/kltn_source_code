"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, RotateCcw, Building2, User, CheckSquare, FileText, Link2, Clock } from "lucide-react";
import { revertTaskAction } from "../actions";
import { QcReviewButton } from "./QcReviewButton";
import { toast } from "sonner";
import { UserProfilePopover, AssigneeInfo } from "@/components/ui/UserProfilePopover";

interface ReviewTaskItem {
  id: string;
  title: string;
  period: string;
  status: string;
  templateCode: string;
  benchmarkHours: number | null;
  actualHours: number | null;
  completedAt: string | null;
  submittedByMe: boolean;
  canReview: boolean;
  customerId: string;
  customerName: string;
  categoryName: string;
  assigneeName: string;
  assignee?: AssigneeInfo | null;
  reviewerName: string;
  reviewer?: AssigneeInfo | null;
  checklist: { id: string; title: string; done: boolean }[];
  deliverables: { id: string; type: "FILE" | "LINK"; title: string; url: string | null; attachmentId: string | null; originalName: string | null }[];
  reverts: { id: string; reason: string; createdAt: Date }[];
}

interface ReviewQueueListProps {
  tasks: ReviewTaskItem[];
}

const reviewViews = [
  { id: "mine", label: "Tôi đã nộp", empty: "Bạn chưa có công việc đang chờ duyệt." },
  { id: "review", label: "Chờ tôi duyệt", empty: "Bạn không có công việc cần duyệt." },
] as const;

export function ReviewQueueList({ tasks }: ReviewQueueListProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [revertTaskId, setRevertTaskId] = useState<string | null>(null);
  const [revertReason, setRevertReason] = useState("");
  const [view, setView] = useState<(typeof reviewViews)[number]["id"]>(() =>
    tasks.some(task => task.submittedByMe) ? "mine" : "review",
  );
  const visibleTasks = {
    mine: tasks.filter(task => task.submittedByMe),
    review: tasks.filter(task => task.canReview),
  };

  const handleRevertSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!revertTaskId || !revertReason.trim()) return;

    startTransition(async () => {
      const res = await revertTaskAction(revertTaskId, revertReason.trim());
      if (res.success) {
        toast.success("Đã gửi yêu cầu làm lại cho nhân viên phụ trách.");
        setRevertTaskId(null);
        setRevertReason("");
        router.refresh();
      } else {
        toast.error(res.error || "Không thể gửi yêu cầu hoàn tác");
      }
    });
  };

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Danh sách chờ duyệt" className="inline-flex flex-wrap gap-1 rounded-lg border border-brand-200 bg-brand-50 p-1">
        {reviewViews.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand-500 ${view === id ? "bg-brand-500 text-white" : "text-brand-700 hover:bg-brand-100"}`}>
            {label} ({visibleTasks[id].length})
          </button>
        ))}
      </div>

      {visibleTasks[view].length === 0 && (
        <div className="space-y-2 rounded-lg border border-dashed border-zinc-200 p-12 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-brand-500" />
          <p className="text-sm text-zinc-700">{reviewViews.find(item => item.id === view)?.empty}</p>
        </div>
      )}

      {visibleTasks[view].map((task) => {
        const completedChecklist = task.checklist.filter((c) => c.done).length;

        return (
          <div
            key={task.id}
            className="p-5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60  space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-100 dark:border-zinc-800 pb-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                    {task.categoryName}
                  </span>
                  <span className="text-[10px] font-mono font-semibold text-zinc-400">
                    Kỳ {task.period}
                  </span>
                </div>
                <h3 className="font-bold text-base text-zinc-900 dark:text-zinc-100">
                  <Link href={`/tasks/${encodeURIComponent(task.id)}`} className="hover:text-brand-600 hover:underline">{task.title}</Link>
                </h3>
                <p className="text-xs text-zinc-500 flex items-center gap-2">
                  <Building2 className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Khách hàng: <strong>{task.customerName}</strong></span>
                  <span>•</span>
                  <User className="h-3.5 w-3.5 text-zinc-400" />
                  <span className="inline-flex items-center gap-1">
                    Người làm:{" "}
                    {task.assignee || (task.assigneeName && task.assigneeName !== "—") ? (
                      <UserProfilePopover
                        assignee={task.assignee || { name: task.assigneeName }}
                        trigger={
                          <strong className="text-zinc-800 dark:text-zinc-200 hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer">
                            {task.assigneeName}
                          </strong>
                        }
                      />
                    ) : (
                      <strong>{task.assigneeName}</strong>
                    )}
                  </span>
                </p>
              </div>

              {/* Action buttons */}
              {task.canReview ? <div className="flex items-center gap-2">
                <button
                  disabled={pending}
                  onClick={() => setRevertTaskId(task.id)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 text-red-600 dark:border-red-900 dark:text-red-400 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Yêu cầu làm lại</span>
                </button>
                <QcReviewButton taskId={task.id} onChanged={() => router.refresh()} />
              </div> : (
                <span className="inline-flex shrink-0 items-center gap-1 self-start rounded-md border border-purple-200 bg-purple-50 px-2 py-1 text-xs font-semibold text-purple-700">
                  <Clock className="h-3.5 w-3.5" /> Chờ duyệt QC
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 bg-zinc-50 dark:bg-zinc-950/40 p-3 rounded-lg">
              {task.checklist.length > 0 && (
                <div className="flex items-center gap-2">
                  <CheckSquare className="h-4 w-4 text-brand-500" />
                  <span>Checklist <strong>{completedChecklist}/{task.checklist.length}</strong> hoàn thành</span>
                </div>
              )}
              <div className="flex items-center gap-2 text-zinc-500">
                <span className="inline-flex items-center gap-1">
                  Người phụ trách:{" "}
                  {task.assignee || (task.assigneeName && task.assigneeName !== "—") ? (
                    <UserProfilePopover
                      assignee={task.assignee || { name: task.assigneeName }}
                      trigger={
                        <strong className="text-zinc-700 dark:text-zinc-300 hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer">
                          {task.assigneeName || "—"}
                        </strong>
                      }
                    />
                  ) : (
                    <strong className="text-zinc-700 dark:text-zinc-300">{task.assigneeName || "—"}</strong>
                  )}
                </span>
              </div>
              {task.submittedByMe && task.reviewerName !== "—" && <span>Người duyệt <strong className="text-zinc-700">{task.reviewerName}</strong></span>}
            </div>

            <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <p className="mb-2 text-xs font-bold text-zinc-700 dark:text-zinc-200">Hồ sơ đã nộp ({task.deliverables.length})</p>
              <div className="space-y-1.5">{task.deliverables.map((item) => item.type === "FILE" ? <a key={item.id} href={`/api/files/${item.attachmentId}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-xs text-brand-700 hover:underline dark:text-brand-300"><FileText className="h-3.5 w-3.5" />{item.originalName ?? item.title}</a> : <a key={item.id} href={item.url ?? "#"} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-xs text-brand-700 hover:underline dark:text-brand-300"><Link2 className="h-3.5 w-3.5" />{item.title}</a>)}</div>
            </div>

            {/* Revert Form inline */}
            {task.canReview && revertTaskId === task.id && (
              <form onSubmit={handleRevertSubmit} className="p-3 rounded-lg border border-red-200 bg-red-50/40 dark:bg-red-950/20 space-y-2">
                <label className="block text-xs font-bold text-red-700 dark:text-red-400">
                  Lý do từ chối / Yêu cầu làm lại:
                </label>
                <textarea
                  required
                  rows={2}
                  value={revertReason}
                  onChange={(e) => setRevertReason(e.target.value)}
                  placeholder="Mô tả các tiêu chí chưa đạt yêu cầu cần chỉnh sửa lại..."
                  className="w-full text-xs rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-zinc-900 p-2 text-zinc-900 dark:text-zinc-100 focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRevertTaskId(null)}
                    className="px-3 py-1 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 rounded-lg"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={pending}
                    className="px-3 py-1 text-xs font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700"
                  >
                    Gửi yêu cầu
                  </button>
                </div>
              </form>
            )}
          </div>
        );
      })}
    </div>
  );
}
