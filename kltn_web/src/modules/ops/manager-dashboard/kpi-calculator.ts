import type { TaskStatus } from "@prisma/client";
import { isStepComplete } from "../parent-status";
import { applyCap, sessionHours } from "../work-time";
import { calendarDaysUntil, vietnamDay } from "./filters";

export const STATUS_LABELS = {
  todo: "Chưa bắt đầu",
  doing: "Đang làm",
  waiting: "Chờ chứng từ",
  awaitingSubmission: "Chờ nộp QC",
  review: "Chờ duyệt QC",
  stuck: "Vướng mắc",
  done: "Hoàn thành / Đã bàn giao",
};
export type StatusBucket = keyof typeof STATUS_LABELS;
export const SOURCE_LABELS = { sop: "Quy trình dịch vụ", adhoc: "Giao tay / Sự vụ", annual: "Quyết toán năm", other: "Việc khác" };
export type Source = keyof typeof SOURCE_LABELS;
export const ADHOC_LABELS = { customer: "Gắn khách hàng", internal: "Nội bộ", meeting: "Từ cuộc họp" };
export type Adhoc = keyof typeof ADHOC_LABELS;

export type TaskEvent = { actionType: string; actorId: string | null; createdAt: Date };
export type Submission = { submittedAt: Date; approvedAt: Date | null; approvedById: string | null };
export type ReturnEvent = { revertedAt: Date; revertedById: string | null };

export type Unit = {
  id: string;
  title: string;
  jobId: string;
  source: Source;
  adhoc: Adhoc | null;
  workerId: string | null;
  supervisorId: string | null;
  stuckOwnerId: string | null;
  status: TaskStatus;
  requiresReview: boolean;
  period: string | null;
  phase: number | null;
  stageLabel: string | null;
  categoryId: string | null;
  customerId: string | null;
  customerName: string | null;
  benchmarkHours: number | null;
  actualHours: number | null;
  hoursCapped: boolean;
  pausedSeconds: number;
  pausedAt: Date | null;
  startedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  dueAt: Date | null;
  completedAt: Date | null;
  waitStartedAt: Date | null;
  stuckAt: Date | null;
  stuckLevel: string | null;
  lastActivityAt: Date | null;
  submissions: Submission[];
  reverts: ReturnEvent[];
  events: TaskEvent[];
};

export function isExecutionUnit(hasChildren: boolean, isSopContainer: boolean): boolean {
  return !hasChildren && !isSopContainer;
}

export function taskBucket(task: Pick<Unit, "status" | "requiresReview">): StatusBucket {
  if (isStepComplete(task)) return "done";
  switch (task.status) {
    case "IN_PROGRESS": return "doing";
    case "WAITING_DOCS": return "waiting";
    case "DONE": return "awaitingSubmission";
    case "REVIEW": return "review";
    case "STUCK": return "stuck";
    default: return "todo";
  }
}

export const elapsedHours = (start: Date, end: Date) => Math.max(0, (end.getTime() - start.getTime()) / 3_600_000);
export const percent = (numerator: number, denominator: number) => denominator > 0 ? numerator / denominator * 100 : null;

export type Deadline = "early" | "onTime" | "late" | "overdue" | "dueSoon" | "none";

export function deadlineStatus(dueAt: Date | null, finished: boolean, completedAt: Date | null, now: Date): Deadline {
  if (!dueAt) return "none";
  if (!finished) {
    if (dueAt < now) return "overdue";
    return calendarDaysUntil(dueAt, now) <= 3 ? "dueSoon" : "none";
  }
  if (!completedAt) return "none";
  if (completedAt > dueAt) return "late";
  return vietnamDay(completedAt) === vietnamDay(dueAt) ? "onTime" : "early";
}

export function workerCompletion(unit: Unit) {
  const latest = unit.submissions.at(-1);
  if (unit.requiresReview && unit.status === "REVIEW" && latest) return { finished: true, timestamp: latest.submittedAt };
  const finished = isStepComplete(unit);
  const approved = unit.requiresReview ? unit.submissions.findLast((record) => record.approvedAt !== null) : undefined;
  return { finished, timestamp: approved?.submittedAt ?? (unit.requiresReview ? null : unit.completedAt) };
}

export function waitIntervals(unit: Unit, now: Date): [Date, Date][] {
  const result: [Date, Date][] = [];
  let start: Date | null = null;
  for (const event of unit.events) {
    switch (event.actionType) {
      case "ops.waitForDocs":
        start ??= event.createdAt;
        break;
      case "ops.docsReceived":
      case "ops.startTask":
      case "ops.markStuck":
      case "ops.completeTask":
      case "ops.completeTask.redo":
      case "ops.submitTaskForReview":
      case "ops.revertTask":
        if (start && event.createdAt >= start) result.push([start, event.createdAt]);
        start = null;
        break;
    }
  }
  if (unit.status === "WAITING_DOCS") {
    const open = unit.waitStartedAt ?? start;
    if (open && open < now) result.push([open, now]);
  }
  return result;
}

export function workloadLabel(remaining: number, capacity: number | null): string | null {
  if (capacity === null) return null;
  if (!capacity) return remaining > 0 ? "Quá tải" : null;
  const ratio = remaining / capacity;
  return ratio > 1 ? "Quá tải" : ratio >= 0.8 ? "Cân bằng" : "Nhẹ";
}

export function compositeKpi(total: number, completion: number | null, otd: number | null, fpy: number | null) {
  if (!total) return null;
  const factors = [[completion, 40], [otd, 35], [fpy, 25]] as const;
  const covered = factors.filter(([value]) => value !== null);
  return percent(
    covered.reduce((sum, [value, weight]) => sum + (value ?? 0) * weight / 100, 0),
    covered.reduce((sum, [, weight]) => sum + weight, 0),
  );
}

export function calculateKpis(units: Unit[], now: Date, month?: { gte: Date; lt: Date }) {
  const buckets = { todo: 0, doing: 0, waiting: 0, awaitingSubmission: 0, review: 0, stuck: 0, done: 0 };
  const deadlines = { early: 0, onTime: 0, late: 0, overdue: 0, dueSoon: 0, none: 0 };
  const workerDeadlines = { ...deadlines };
  let activeOverdue = 0, completedLate = 0, waitHours = 0, waitDuringLate = 0;
  let benchmark = 0, earned = 0, earnedInMonth = 0, unestimatedOpen = 0;
  let recorded = 0, running = 0, timer = 0, capped = 0, missingTimer = 0, comparable = 0, comparableBenchmark = 0, comparableActual = 0;
  let rework = 0, firstPass = 0, qcDecided = 0, cycleHours = 0, cycles = 0, stuckOverFourHours = 0;
  const activeCustomers = new Set<string>();
  for (const unit of units) {
    const bucket = taskBucket(unit);
    buckets[bucket]++;
    const finished = bucket === "done";
    if (!finished && unit.customerId) activeCustomers.add(unit.customerId);
    if (unit.status === "STUCK" && unit.stuckAt && elapsedHours(unit.stuckAt, now) >= 4) stuckOverFourHours++;
    const classification = deadlineStatus(unit.dueAt, finished, unit.completedAt, now);
    deadlines[classification]++;
    const worker = workerCompletion(unit);
    workerDeadlines[deadlineStatus(unit.dueAt, worker.finished, worker.timestamp, now)]++;
    const lateEnd = classification === "overdue" ? now : classification === "late" ? unit.completedAt : null;
    if (unit.dueAt && lateEnd) {
      const duration = elapsedHours(unit.dueAt, lateEnd);
      if (finished) completedLate += duration;
      else activeOverdue += duration;
    }
    for (const [start, end] of waitIntervals(unit, now)) {
      waitHours += elapsedHours(start, end);
      if (unit.dueAt && lateEnd) {
        waitDuringLate += elapsedHours(new Date(Math.max(start.getTime(), unit.dueAt.getTime())), new Date(Math.min(end.getTime(), lateEnd.getTime())));
      }
    }

    const standard = unit.source === "sop" ? Math.max(0, unit.benchmarkHours ?? 0) : 0;
    benchmark += standard;
    if (!finished && standard <= 0) unestimatedOpen++;
    if (finished) {
      earned += standard;
      if (month && unit.completedAt && unit.completedAt >= month.gte && unit.completedAt < month.lt) earnedInMonth += standard;
      const started = unit.events.find((event) => event.actionType === "ops.startTask")?.createdAt ?? unit.startedAt;
      if (started && unit.completedAt && started <= unit.completedAt) {
        cycleHours += elapsedHours(started, unit.completedAt);
        cycles++;
      }
    }
    // DONE can contain recorded hours while an approval is still pending.
    if (unit.actualHours !== null && (finished || bucket === "review" || bucket === "awaitingSubmission")) {
      recorded += unit.actualHours;
      if (unit.hoursCapped) capped++;
      else if (!unit.startedAt) missingTimer++;
      else {
        timer++;
        if (standard > 0 && unit.reverts.length === 0) {
          comparable++;
          comparableBenchmark += standard;
          comparableActual += unit.actualHours;
        }
      }
    } else if (!finished && unit.startedAt && (bucket === "doing" || bucket === "waiting")) {
      running += applyCap(sessionHours({ ...unit, now }), unit.benchmarkHours).hours;
    }
    rework += unit.reverts.length;
    const firstSubmission = unit.submissions[0];
    const returnedFromQc = firstSubmission && unit.reverts.some(row => row.revertedAt >= firstSubmission.submittedAt);
    if (unit.requiresReview && (returnedFromQc || unit.submissions.some((row) => row.approvedAt !== null))) {
      qcDecided++;
      if (!returnedFromQc) firstPass++;
    }
  }

  const completion = percent(buckets.done, units.length);
  const otd = percent(deadlines.early + deadlines.onTime, deadlines.early + deadlines.onTime + deadlines.late + deadlines.overdue);
  const workerOtd = percent(workerDeadlines.early + workerDeadlines.onTime, workerDeadlines.early + workerDeadlines.onTime + workerDeadlines.late + workerDeadlines.overdue);
  const fpy = percent(firstPass, qcDecided);
  return {
    total: units.length, buckets, deadlines, workerDeadlines, completion, otd, workerOtd, fpy, qcDecided, rework,
    score: compositeKpi(units.length, completion, workerOtd, fpy),
    activeOverdue, completedLate, waitHours, waitDuringLate, stuckOverFourHours,
    benchmark, earned, earnedInMonth, weighted: percent(earned, benchmark), remaining: Math.max(0, benchmark - earned), unestimatedOpen,
    recorded, running, timer, capped, missingTimer, comparable,
    variance: comparable ? comparableActual - comparableBenchmark : null,
    actualToStandard: percent(comparableActual, comparableBenchmark),
    activeCustomers: activeCustomers.size, cycleHours: cycles > 0 ? cycleHours / cycles : null,
  };
}
