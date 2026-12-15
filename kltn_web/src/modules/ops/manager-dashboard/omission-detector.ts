import { isStepComplete } from "../parent-status";
import { calendarDaysUntil } from "./filters";
import { elapsedHours, taskBucket, type Source, type TaskEvent, type Unit } from "./kpi-calculator";

export const RADAR_LABELS = {
  missing: "Dịch vụ chưa sinh việc",
  staffing: "Thiếu người / Trùng lịch nghỉ",
  stale: "Việc chưa xử lý",
  workflow: "QC / Vướng mắc / Bàn giao",
  batch: "Đợt giao đồng loạt",
};
export type RadarGroup = keyof typeof RADAR_LABELS;
export type RadarItem = {
  id: string;
  group: RadarGroup;
  title: string;
  detail: string;
  taskId?: string;
  customerId?: string;
  serviceId?: string;
  urgent?: boolean;
  tasks?: { id: string; title: string }[];
};

export type Job = {
  id: string;
  title: string;
  source: Source;
  units: Unit[];
  managerId: string | null;
  assigneeId: string | null;
  workerId: string | null;
  customerId: string | null;
  period: string | null;
  categoryId: string | null;
  batchId: string | null;
  hasChildren: boolean;
  isSopContainer: boolean;
  complete: boolean;
  delivered: boolean;
  locked: boolean;
};

type StaffStatus = { name: string; active: boolean };

export function detectOmissions(units: Unit[], jobs: Job[], now: Date, staff: Map<string, StaffStatus>,
  hasLeaveConflict: (unit: Unit) => boolean): RadarItem[] {
  const items: RadarItem[] = [];
  const add = (group: RadarGroup, subject: { id: string; title: string }, key: string, detail: string, urgent = false) => {
    items.push({ id: key + ":" + subject.id, group, title: subject.title, detail, taskId: subject.id, urgent });
  };
  for (const unit of units) {
    if (isStepComplete(unit)) continue;
    const worker = unit.workerId ? staff.get(unit.workerId) : undefined;
    const reviewer = unit.supervisorId ? staff.get(unit.supervisorId)?.name : undefined;
    if (!unit.workerId) add("staffing", unit, "unassigned", "Chưa có người thực hiện.", true);
    else if (worker && !worker.active) add("staffing", unit, "inactive", "Người được giao đã ngừng hoạt động.", true);
    else if (hasLeaveConflict(unit)) add("staffing", unit, "leave", "Hạn xử lý trùng lịch nghỉ đã duyệt.");

    if (unit.status === "TODO" && unit.dueAt && calendarDaysUntil(unit.dueAt, now) <= 3) {
      add("stale", unit, "untouched", unit.dueAt < now ? "Quá hạn và chưa bắt đầu." : "Sắp đến hạn trong 3 ngày.", unit.dueAt < now);
    }
    if ((unit.status === "IN_PROGRESS" || unit.status === "WAITING_DOCS") &&
      elapsedHours(unit.lastActivityAt ?? unit.updatedAt, now) > 120) {
      add("stale", unit, "stale", "Hơn 5 ngày chưa có cập nhật.");
    }
    if (taskBucket(unit) === "awaitingSubmission" && unit.completedAt && elapsedHours(unit.completedAt, now) >= 24) {
      add("workflow", unit, "submission", "Đã thực hiện xong, chờ nộp QC từ 24 giờ.");
    }
    const latest = unit.submissions.at(-1);
    if (unit.status === "REVIEW" && latest && elapsedHours(latest.submittedAt, now) >= 24) {
      add("workflow", unit, "review", `Chờ duyệt từ 24 giờ · ${reviewer ?? "Chưa xác định người duyệt trong phạm vi xem"}.`, true);
    }
    if (unit.status === "STUCK") {
      const urgent = Boolean(unit.stuckAt && elapsedHours(unit.stuckAt, now) >= 4);
      const owner = unit.stuckOwnerId ? staff.get(unit.stuckOwnerId)?.name : undefined;
      add("workflow", unit, "stuck", [
        urgent ? "Vướng mắc từ 4 giờ" : "Vướng mắc cần xử lý",
        unit.stuckLevel === "MANAGER" ? "Cấp quản lý" : "Cấp phụ trách",
        owner,
      ].filter(Boolean).join(" · "), urgent);
    }
  }
  for (const job of jobs) {
    if (job.isSopContainer && !job.hasChildren) add("missing", job, "empty-sop", "Job SOP đã tồn tại nhưng chưa có bước thực thi. Kiểm tra cấu hình.");
    if (!job.complete && job.hasChildren && (!job.managerId || !job.assigneeId)) {
      add("staffing", job, "job-owner", "Job thiếu quản lý hoặc người phụ trách.");
    }
    if (job.customerId && job.complete && !job.delivered && (job.hasChildren || job.units.length > 0)) {
      add("workflow", job, "handover", "Đã xong công việc, chưa có hồ sơ bàn giao còn hiệu lực.");
    }
  }
  const batches = Map.groupBy(jobs.filter(job => job.batchId), job => job.batchId!);
  for (const [id, batch] of batches) {
    const done = batch.filter(job => job.complete).length;
    const late = batch.filter(job => job.units.some(unit => !isStepComplete(unit) && unit.dueAt && unit.dueAt < now));
    const lateWorkers = [...new Set(late.flatMap(job => {
      const ids = job.units.filter(unit => !isStepComplete(unit) && unit.dueAt && unit.dueAt < now).map(unit => unit.workerId);
      return ids.flatMap(workerId => workerId && staff.has(workerId) ? [staff.get(workerId)!.name] : []);
    }))];
    items.push({ id, group: "batch", title: batch[0].title, urgent: late.length > 0,
      detail: `${done}/${batch.length} đã xong · ${late.length} đang trễ${lateWorkers.length ? " · " + lateWorkers.join(", ") : ""}`,
      tasks: (late.length ? late : batch).map(job => ({ id: job.id, title: job.title })),
    });
  }
  return items.sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)) || a.id.localeCompare(b.id));
}

export function calculateAging(units: Unit[], now: Date) {
  const entries = ["todo", "waiting", "review", "stuck"] as const;
  return entries.map(bucket => {
    const samples = units.filter(unit => taskBucket(unit) === bucket).flatMap(unit => {
      const since = bucket === "todo" ? unit.reverts.at(-1)?.revertedAt ?? unit.createdAt
        : bucket === "waiting" ? unit.waitStartedAt
        : bucket === "review" ? unit.submissions.at(-1)?.submittedAt : unit.stuckAt;
      return since ? [elapsedHours(since, now)] : [];
    });
    return { bucket, count: samples.length, hours: samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : null };
  });
}

function closedStuckEvents(events: TaskEvent[]) {
  let opened: Date | null = null;
  const results: { actorId: string; hours: number }[] = [];
  for (const event of events) {
    if (event.actionType === "ops.markStuck") opened = event.createdAt;
    if (event.actionType === "ops.resolveStuck") {
      if (opened && event.actorId) results.push({ actorId: event.actorId, hours: elapsedHours(opened, event.createdAt) });
      opened = null;
    }
  }
  return results;
}

export function reviewerMetrics(units: Unit[], now: Date, staff: Map<string, StaffStatus>) {
  const rows = new Map<string, { id: string; name: string; pending: number; pendingStuck: number; oldestHours: number; reviews: number[]; resolutions: number[] }>();
  const getRow = (id: string | null) => {
    if (!id || !staff.has(id)) return null;
    if (!rows.has(id)) rows.set(id, { id, name: staff.get(id)!.name, pending: 0, pendingStuck: 0, oldestHours: 0, reviews: [], resolutions: [] });
    return rows.get(id)!;
  };
  for (const unit of units) {
    const bucket = taskBucket(unit);
    const latest = unit.submissions.at(-1);
    if (bucket === "review" && latest) {
      const row = getRow(unit.supervisorId);
      if (row) {
        row.pending++;
        row.oldestHours = Math.max(row.oldestHours, elapsedHours(latest.submittedAt, now));
      }
    }
    if (bucket === "stuck" && unit.stuckAt) {
      const row = getRow(unit.stuckOwnerId);
      if (row) {
        row.pendingStuck++;
        row.oldestHours = Math.max(row.oldestHours, elapsedHours(unit.stuckAt, now));
      }
    }
    for (const [index, submission] of unit.submissions.entries()) {
      const next = unit.submissions[index + 1]?.submittedAt;
      const firstReturn = unit.reverts.find(row => row.revertedAt >= submission.submittedAt && (!next || row.revertedAt < next));
      if (firstReturn && (!submission.approvedAt || firstReturn.revertedAt < submission.approvedAt)) {
        getRow(firstReturn.revertedById)?.reviews.push(elapsedHours(submission.submittedAt, firstReturn.revertedAt));
      } else if (submission.approvedAt) {
        getRow(submission.approvedById)?.reviews.push(elapsedHours(submission.submittedAt, submission.approvedAt));
      }
    }
    for (const row of closedStuckEvents(unit.events)) getRow(row.actorId)?.resolutions.push(row.hours);
  }
  const average = (values: number[]) => values.length ? values.reduce((sum, num) => sum + num, 0) / values.length : null;
  return [...rows.values()].map(({ reviews, resolutions, ...row }) => ({
    ...row, qcCount: reviews.length, qcHours: average(reviews), resolved: resolutions.length, resolutionHours: average(resolutions),
  })).sort((a, b) => b.pending + b.pendingStuck - a.pending - a.pendingStuck || b.oldestHours - a.oldestHours);
}
