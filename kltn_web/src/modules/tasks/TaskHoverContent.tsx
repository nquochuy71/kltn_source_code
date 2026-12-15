import type { TaskStatus } from "@prisma/client";
import { TASK_STATUS_LABEL, formatDate, daysUntil } from "@/lib/format";
import type { PhaseSummary } from "@/modules/ops/phase-summary";

export type TaskHoverInfo = {
  title: string;
  customerName: string | null;
  fileCode?: string | null;
  status: TaskStatus;
  phase?: number | null;
  period: string | null;
  dueAt: string | null;
  assigneeName: string | null;
  phases?: PhaseSummary[];
};

const PHASE_SHORT: Record<number, string> = { 1: "Sổ sách", 2: "Kiểm soát", 3: "Kê khai", 4: "Bàn giao" };

function lineClass(l: string): string {
  if (l.startsWith("Vướng")) return "text-red-600 dark:text-red-400";
  if (l.startsWith("Chờ tài liệu")) return "text-amber-600 dark:text-amber-400";
  if (l.startsWith("Chờ duyệt") || l.startsWith("Đang review")) return "text-purple-600 dark:text-purple-400";
  if (l.startsWith("Chờ")) return "text-amber-600 dark:text-amber-400";
  if (l.startsWith("Đang làm")) return "text-blue-700 dark:text-blue-400";
  if (l === "Hoàn thành") return "text-green-700 dark:text-green-400";
  return "text-zinc-500 dark:text-zinc-400";
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-xs">
      <dt className="w-20 shrink-0 text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className="min-w-0 flex-1 text-zinc-900 dark:text-zinc-100">{children}</dd>
    </div>
  );
}

export function TaskHoverContent({ task }: { task: TaskHoverInfo }) {
  const dd = daysUntil(task.dueAt);
  const open = task.status !== "DONE" && task.status !== "SUBMITTED";
  return (
    <div className="space-y-2 p-1 text-left">
      <div>
        {task.customerName && (
          <div className="text-sm font-semibold leading-snug text-brand-700 dark:text-brand-400">
            {task.fileCode ? <span className="num mr-1 text-brand-500 font-bold">[{task.fileCode}]</span> : null}
            {task.customerName}
          </div>
        )}
        <div className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">{task.title}</div>
      </div>
      <dl className="space-y-1 border-t border-zinc-100 dark:border-zinc-800 pt-2">
        <Row label="Trạng thái">{TASK_STATUS_LABEL[task.status] ?? task.status}</Row>
        {task.phase ? <Row label="Giai đoạn">GĐ{task.phase}</Row> : null}
        {task.period && <Row label="Kỳ"><span className="num font-medium">{task.period}</span></Row>}
        {task.dueAt && (
          <Row label="Hạn chót">
            <span className="num">{formatDate(task.dueAt)}</span>
            {open && dd != null && (
              <span className={dd < 0 ? "ml-1 font-medium text-red-600" : "ml-1 text-zinc-500"}>
                {dd < 0 ? `· quá ${-dd} ngày` : dd === 0 ? "· hôm nay" : `· còn ${dd} ngày`}
              </span>
            )}
          </Row>
        )}
        <Row label="Phụ trách">{task.assigneeName ?? "—"}</Row>
      </dl>
      {task.phases && task.phases.length > 0 && (
        <div className="border-t border-zinc-100 dark:border-zinc-800 pt-2">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Tiến độ chi tiết</div>
          <div className="space-y-1.5">
            {task.phases.map((p) => (
              <div key={p.phase} className="flex gap-2 text-xs">
                <div className="w-[4.5rem] shrink-0 text-zinc-800 dark:text-zinc-200">GĐ{p.phase}: {PHASE_SHORT[p.phase] ?? ""}</div>
                <div className="num w-10 shrink-0 text-zinc-500 dark:text-zinc-400 font-medium">[{p.done}/{p.total}]</div>
                <div className="min-w-0 flex-1">
                  {p.lines.map((l, i) => <div key={i} className={lineClass(l)}>{l}</div>)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
