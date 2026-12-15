"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Trash2,
  UserPlus,
  Calendar,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Loader2,
  X,
} from "lucide-react";
import {
  TASK_STATUS_LABEL,
  TASK_STATUS_COLOR,
  formatDate,
  daysUntil,
} from "@/lib/format";
import { TaskStatusSelect } from "./TaskStatusSelect";
import { Pagination } from "@/components/common/Pagination";
import { deleteTasks, bulkAssignTasks, bulkUpdateDueAt } from "./actions";
import { TaskPanel } from "./TaskPanel";
import type { Option } from "./TaskBoard";
import { cn } from "@/lib/utils";
import type { TaskStatus } from "@prisma/client";
import { toast } from "sonner";

export type TableTaskRow = {
  id: string;
  title: string;
  type?: string | null;
  period: string | null;
  phase?: number | null;
  status: TaskStatus;
  requiresReview?: boolean;
  dueAt: Date | string | null;
  customer: { id: string; name: string; fileCode?: string | null } | null;
  assignee: { id?: string; name: string } | null;
  progressPercent?: number;
  progressLabel?: string;
  parentTitle?: string | null;
  statusIsAutomatic: boolean;
};

export function TasksTable({
  tasks,
  total,
  page,
  size,
  countMap,
  activeStatus,
  keep = {},
  canManage = false,
  customers = [],
  staff = [],
  managers = [],
  currentUserId = "",
  sort,
  dir,
}: {
  tasks: TableTaskRow[];
  total: number;
  page: number;
  size: number;
  countMap: Record<string, number>;
  activeStatus?: string;
  keep?: Record<string, string>;
  canManage?: boolean;
  customers?: Option[];
  staff?: Option[];
  managers?: Option[];
  currentUserId?: string;
  sort?: string;
  dir?: string;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const allOnPage = tasks.length > 0 && tasks.every((t) => sel.has(t.id));

  // Modals cho Bulk Actions
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState("");
  const [isDueModalOpen, setIsDueModalOpen] = useState(false);
  const [selectedDueDate, setSelectedDueDate] = useState("");
  const [isBulkLoading, setIsBulkLoading] = useState(false);

  const toggle = (id: string) =>
    setSel((p) => {
      const n = new Set(p);
      if (n.has(id)) {
        n.delete(id);
      } else {
        n.add(id);
      }
      return n;
    });

  const toggleAll = () =>
    setSel((p) => {
      if (tasks.every((t) => p.has(t.id))) return new Set();
      return new Set(tasks.map((t) => t.id));
    });

  const chip = (status?: TaskStatus) => {
    const p = new URLSearchParams({ view: "table", ...keep });
    if (status) p.set("status", status);
    return `/tasks?${p.toString()}`;
  };

  const sortLink = (field: string) => {
    const p = new URLSearchParams(keep);
    p.set("view", "table");
    if (activeStatus) p.set("status", activeStatus);
    if (sort === field) {
      if (dir === "asc") {
        p.set("sort", field);
        p.set("dir", "desc");
      } else {
        p.delete("sort");
        p.delete("dir");
      }
    } else {
      p.set("sort", field);
      p.set("dir", "asc");
    }
    p.delete("page");
    return `/tasks?${p.toString()}`;
  };

  const handleDeleteBatch = async () => {
    if (!confirm(`Bạn có chắc muốn xóa ${sel.size} công việc đã chọn?`)) return;
    setIsBulkLoading(true);
    try {
      const res = await deleteTasks([...sel]);
      if (res.ok) {
        toast.success(`Đã xóa ${sel.size} công việc`);
        setSel(new Set());
        router.refresh();
      } else {
        toast.error(res.error || "Lỗi xóa công việc");
      }
    } catch {
      toast.error("Lỗi khi kết nối máy chủ");
    } finally {
      setIsBulkLoading(false);
    }
  };

  const handleBulkAssign = async () => {
    if (!selectedAssigneeId) {
      toast.error("Vui lòng chọn nhân viên phụ trách");
      return;
    }
    setIsBulkLoading(true);
    try {
      const res = await bulkAssignTasks([...sel], selectedAssigneeId);
      if (res.ok) {
        toast.success(`Đã phân công ${res.data?.count ?? sel.size} công việc thành công`);
        setSel(new Set());
        setIsAssignModalOpen(false);
        setSelectedAssigneeId("");
        router.refresh();
      } else {
        toast.error(res.error || "Không thể phân công công việc");
      }
    } catch {
      toast.error("Lỗi khi kết nối máy chủ");
    } finally {
      setIsBulkLoading(false);
    }
  };

  const handleBulkUpdateDue = async () => {
    if (!selectedDueDate) {
      toast.error("Vui lòng chọn ngày hạn chót");
      return;
    }
    setIsBulkLoading(true);
    try {
      const res = await bulkUpdateDueAt([...sel], selectedDueDate);
      if (res.ok) {
        toast.success(`Đã cập nhật hạn chót cho ${res.data?.count ?? sel.size} công việc`);
        setSel(new Set());
        setIsDueModalOpen(false);
        setSelectedDueDate("");
        router.refresh();
      } else {
        toast.error(res.error || "Không thể cập nhật hạn chót");
      }
    } catch {
      toast.error("Lỗi khi kết nối máy chủ");
    } finally {
      setIsBulkLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Chip trạng thái */}
      <div className="flex flex-wrap gap-2">
        <Link
          href={chip()}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-semibold  transition-colors",
            !activeStatus
              ? "bg-brand-500 text-white"
              : "bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800",
          )}
        >
          Tất cả ({total})
        </Link>
        {(Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((s) => (
          <Link
            key={s}
            href={chip(s)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold  transition-colors",
              TASK_STATUS_COLOR[s],
              activeStatus === s ? "ring-2 ring-brand-500 font-bold" : "",
            )}
          >
            {TASK_STATUS_LABEL[s]} ({countMap[s] ?? 0})
          </Link>
        ))}
      </div>

      {/* Thanh tác vụ chọn nhiều (Bulk Actions Bar) */}
      {canManage && sel.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-200 dark:border-brand-900 bg-brand-50/70 dark:bg-brand-950/30 px-4 py-2.5 text-xs ">
          <span className="font-semibold text-brand-800 dark:text-brand-300">
            Đã chọn {sel.size} công việc
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setSel(new Set())}
              disabled={isBulkLoading}
              className="rounded-md px-2.5 py-1 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-50"
            >
              Bỏ chọn
            </button>
            <button
              onClick={() => setIsAssignModalOpen(true)}
              disabled={isBulkLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-300 dark:border-brand-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-brand-950/50  disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" /> Giao việc ({sel.size})
            </button>
            <button
              onClick={() => setIsDueModalOpen(true)}
              disabled={isBulkLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-300 dark:border-brand-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-brand-950/50  disabled:opacity-50"
            >
              <Calendar className="h-3.5 w-3.5" /> Đổi hạn ({sel.size})
            </button>
            <button
              onClick={handleDeleteBatch}
              disabled={isBulkLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700  disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Xóa ({sel.size})
            </button>
          </div>
        </div>
      )}

      {/* Bảng danh sách */}
      <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 ">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 uppercase font-semibold text-zinc-500 dark:text-zinc-400">
            <tr>
              {canManage && (
                <th className="w-10 px-3 py-3">
                  <input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Chọn tất cả" />
                </th>
              )}
              <th className="px-3 py-3">
                <Link href={sortLink("title")} className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100">
                  <span>Công việc</span>
                  {sort === "title" ? (
                    dir === "desc" ? <ArrowDown className="h-3 w-3 text-brand-600" /> : <ArrowUp className="h-3 w-3 text-brand-600" />
                  ) : (
                    <ArrowUpDown className="h-3 w-3 opacity-40 hover:opacity-100" />
                  )}
                </Link>
              </th>
              <th className="px-3 py-3">
                <Link href={sortLink("period")} className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100">
                  <span>Kỳ</span>
                  {sort === "period" ? (
                    dir === "desc" ? <ArrowDown className="h-3 w-3 text-brand-600" /> : <ArrowUp className="h-3 w-3 text-brand-600" />
                  ) : (
                    <ArrowUpDown className="h-3 w-3 opacity-40 hover:opacity-100" />
                  )}
                </Link>
              </th>
              <th className="px-3 py-3">Giai đoạn</th>
              <th className="px-3 py-3">Tiến độ</th>
              <th className="px-3 py-3">
                <Link href={sortLink("customer")} className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100">
                  <span>Khách hàng</span>
                  {sort === "customer" ? (
                    dir === "desc" ? <ArrowDown className="h-3 w-3 text-brand-600" /> : <ArrowUp className="h-3 w-3 text-brand-600" />
                  ) : (
                    <ArrowUpDown className="h-3 w-3 opacity-40 hover:opacity-100" />
                  )}
                </Link>
              </th>
              <th className="px-3 py-3">Phụ trách</th>
              <th className="px-3 py-3">
                <Link href={sortLink("dueAt")} className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100">
                  <span>Hạn chót</span>
                  {sort === "dueAt" ? (
                    dir === "desc" ? <ArrowDown className="h-3 w-3 text-brand-600" /> : <ArrowUp className="h-3 w-3 text-brand-600" />
                  ) : (
                    <ArrowUpDown className="h-3 w-3 opacity-40 hover:opacity-100" />
                  )}
                </Link>
              </th>
              <th className="px-3 py-3">
                <Link href={sortLink("status")} className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100">
                  <span>Trạng thái</span>
                  {sort === "status" ? (
                    dir === "desc" ? <ArrowDown className="h-3 w-3 text-brand-600" /> : <ArrowUp className="h-3 w-3 text-brand-600" />
                  ) : (
                    <ArrowUpDown className="h-3 w-3 opacity-40 hover:opacity-100" />
                  )}
                </Link>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {tasks.map((t) => {
              const dd = daysUntil(t.dueAt);
              const isOpen = t.status !== "DONE" && t.status !== "SUBMITTED";
              return (
                <tr
                  key={t.id}
                  className={cn(
                    "hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors",
                    sel.has(t.id) && "bg-brand-50/40 dark:bg-brand-950/20",
                  )}
                >
                  {canManage && (
                    <td className="px-3 py-3">
                      <input type="checkbox" checked={sel.has(t.id)} onChange={() => toggle(t.id)} />
                    </td>
                  )}
                  {/* Cột Công việc */}
                  <td className="px-3 py-3 max-w-[260px]">
                    <button
                      type="button"
                      onClick={() => setSelectedId(t.id)}
                      className="font-semibold text-brand-600 dark:text-brand-400 hover:underline text-left line-clamp-2 cursor-pointer"
                      title="Xem chi tiết công việc"
                    >
                      {t.title}
                    </button>
                    {t.parentTitle && (
                      <div className="text-[11px] text-zinc-400 truncate">Thuộc: {t.parentTitle}</div>
                    )}
                  </td>

                  {/* Cột Kỳ kê khai */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    {t.period ? (
                      <span className="font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
                        {t.period}
                      </span>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>

                  {/* Cột Giai đoạn */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    {t.phase === 1 ? (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800">
                        GĐ1
                      </span>
                    ) : t.phase === 2 ? (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800">
                        GĐ2
                      </span>
                    ) : t.phase === 3 ? (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800">
                        GĐ3
                      </span>
                    ) : t.phase === 4 ? (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800">
                        GĐ4
                      </span>
                    ) : t.phase ? (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
                        GĐ{t.phase}
                      </span>
                    ) : (
                      <span className="text-zinc-400 text-[11px]">—</span>
                    )}
                  </td>

                  {/* Cột Tiến độ */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="flex flex-col gap-1 min-w-[70px]">
                      <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                        {t.progressLabel ?? "—"}
                      </span>
                      <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all duration-300",
                            (t.progressPercent ?? 0) >= 100
                              ? "bg-emerald-500"
                              : (t.progressPercent ?? 0) >= 50
                              ? "bg-brand-500"
                              : "bg-amber-500",
                          )}
                          style={{ width: `${Math.min(100, Math.max(0, t.progressPercent ?? 0))}%` }}
                        />
                      </div>
                    </div>
                  </td>

                  {/* Cột Khách hàng */}
                  <td className="px-3 py-3">
                    {t.customer ? (
                      <Link
                        href={`/customers/${t.customer.id}`}
                        className="font-medium text-zinc-800 dark:text-zinc-200 hover:text-brand-600 line-clamp-1"
                      >
                        {t.customer.fileCode ? (
                          <span className="num font-bold text-brand-600 mr-1">[{t.customer.fileCode}]</span>
                        ) : null}
                        {t.customer.name}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>

                  {/* Cột Phụ trách */}
                  <td className="px-3 py-3 text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                    {t.assignee?.name ?? "—"}
                  </td>

                  {/* Cột Hạn chót */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className="text-zinc-700 dark:text-zinc-300 font-medium">{formatDate(t.dueAt)}</span>
                    {isOpen && dd != null && (
                      <span
                        className={cn(
                          "ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                          dd < 0
                            ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                            : dd <= 3
                            ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                            : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
                        )}
                      >
                        {dd < 0 ? `quá ${-dd}n` : dd === 0 ? "hôm nay" : `còn ${dd}n`}
                      </span>
                    )}
                  </td>

                  {/* Cột Trạng thái */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <TaskStatusSelect
                      taskId={t.id}
                      value={t.status}
                      taskType={t.type}
                      requiresReview={t.requiresReview}
                      statusIsAutomatic={t.statusIsAutomatic}
                      onChanged={() => router.refresh()}
                    />
                  </td>
                </tr>
              );
            })}
            {tasks.length === 0 && (
              <tr>
                <td colSpan={canManage ? 9 : 8} className="py-12 text-center text-xs text-zinc-400">
                  Không tìm thấy công việc nào phù hợp.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Phân trang */}
      {total > size && <Pagination page={page} size={size} total={total} />}

      {/* Drawer khi click dòng */}
      <TaskPanel
        taskId={selectedId}
        onClose={() => setSelectedId(null)}
        canManage={canManage}
        currentUserId={currentUserId}
        customers={customers}
        staff={staff}
        managers={managers}
        onChanged={() => router.refresh()}
        onDeleted={() => {
          setSelectedId(null);
          router.refresh();
        }}
      />

      {/* Modal Phân công hàng loạt */}
      {isAssignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Giao việc cho {sel.size} công việc
              </h3>
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="py-4 space-y-3">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Chọn người phụ trách mới
              </label>
              <select
                value={selectedAssigneeId}
                onChange={(e) => setSelectedAssigneeId(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-brand-500"
              >
                <option value="">-- Chọn nhân sự --</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Hệ thống sẽ cập nhật người phụ trách và gán đồng bộ cho các bước con chưa hoàn thành của công việc chính.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                disabled={isBulkLoading}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleBulkAssign}
                disabled={isBulkLoading || !selectedAssigneeId}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-700  disabled:opacity-50"
              >
                {isBulkLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Xác nhận phân công
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Đổi hạn chót hàng loạt */}
      {isDueModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Đổi hạn chót cho {sel.size} công việc
              </h3>
              <button
                type="button"
                onClick={() => setIsDueModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="py-4 space-y-3">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Chọn ngày hạn chót mới
              </label>
              <input
                type="date"
                value={selectedDueDate}
                onChange={(e) => setSelectedDueDate(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Hạn chót mới sẽ được áp dụng cho toàn bộ các công việc đã được chọn.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setIsDueModalOpen(false)}
                disabled={isBulkLoading}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleBulkUpdateDue}
                disabled={isBulkLoading || !selectedDueDate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-700  disabled:opacity-50"
              >
                {isBulkLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Xác nhận đổi hạn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
