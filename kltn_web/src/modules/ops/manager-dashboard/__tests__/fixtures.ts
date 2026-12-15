import type { Unit } from "../kpi-calculator";
import type { Job } from "../omission-detector";

export const NOW = new Date("2026-11-29T12:00:00+07:00");
export const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
export const event = (actionType: string, hoursAgo: number, actorId: string | null = null) => ({ actionType, actorId, createdAt: ago(hoursAgo) });

export function unit(overrides: Partial<Unit> = {}): Unit {
  return {
    id: "task", jobId: "job", source: "sop", adhoc: null, title: "Xử lý chứng từ", workerId: "worker",
    supervisorId: "reviewer", stuckOwnerId: "manager", customerId: "client", customerName: "Công ty A",
    requiresReview: false, status: "TODO", dueAt: ago(-24), period: "2026-11", categoryId: "category",
    phase: 1, stageLabel: "Chuẩn bị", benchmarkHours: 4, actualHours: null, hoursCapped: false, startedAt: null,
    pausedSeconds: 0, pausedAt: null, completedAt: null, createdAt: ago(240), updatedAt: ago(1),
    waitStartedAt: null, stuckAt: null, stuckLevel: null, lastActivityAt: null, submissions: [], reverts: [], events: [],
    ...overrides,
  };
}

export function job(overrides: Partial<Job> = {}): Job {
  return {
    id: "job", title: "Kỳ 2026-11", source: "sop", workerId: "worker", assigneeId: "reviewer", managerId: "manager",
    customerId: "client", period: "2026-11", categoryId: "category", batchId: null, units: [unit()],
    hasChildren: true, isSopContainer: true, complete: false, delivered: false, locked: false, ...overrides,
  };
}
