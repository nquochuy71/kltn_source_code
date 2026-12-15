import { describe, expect, it } from "vitest";
import { calculateAging, detectOmissions, reviewerMetrics } from "../omission-detector";
import { ago, event, job, NOW, unit } from "./fixtures";

const staff = new Map([
  ["worker", { name: "Người làm", active: true }],
  ["reviewer", { name: "Người duyệt", active: true }],
  ["manager", { name: "Quản lý", active: true }],
  ["inactive", { name: "Nhân viên cũ", active: false }],
]);

describe("omission radar", () => {
  it("alerts on orphaned tasks, offboarding, approved leave and aging", () => {
    const items = detectOmissions([
      unit({ id: "orphan", workerId: null, dueAt: ago(10) }),
      unit({ id: "inactive", workerId: "inactive", status: "WAITING_DOCS", lastActivityAt: ago(121) }),
      unit({ id: "leave", dueAt: ago(-48) }),
      unit({ id: "recent", status: "IN_PROGRESS", lastActivityAt: ago(120) }),
      unit({ id: "closed", status: "DONE", workerId: null }),
    ], [job({ managerId: null })], NOW, staff, task => task.id === "leave");
    expect(items.map(item => item.id)).toEqual(expect.arrayContaining([
      "unassigned:orphan", "inactive:inactive", "leave:leave", "untouched:orphan", "untouched:leave", "stale:inactive", "job-owner:job",
    ]));
    expect(items).toHaveLength(7);
  });

  it("detects current QC wait, stuck thresholds and only customer handover gaps", () => {
    const items = detectOmissions([
      unit({ id: "submit", status: "DONE", requiresReview: true, completedAt: ago(24) }),
      unit({ id: "review", status: "REVIEW", requiresReview: true, submissions: [{ submittedAt: ago(25), approvedAt: null, approvedById: null }] }),
      unit({ id: "stuck", status: "STUCK", stuckLevel: "MANAGER", stuckAt: ago(4) }),
      unit({ id: "done", status: "SUBMITTED", requiresReview: true, completedAt: ago(30) }),
    ], [
      job({ id: "handover", complete: true }),
      job({ id: "delivered", complete: true, delivered: true }),
      job({ id: "internal", complete: true, customerId: null }),
      job({ id: "empty", hasChildren: false, units: [] }),
    ], NOW, staff, () => false);
    expect(items.map(item => item.id)).toEqual(expect.arrayContaining([
      "submission:submit", "review:review", "stuck:stuck", "handover:handover", "empty-sop:empty",
    ]));
    expect(items.find(item => item.id === "review:review")?.detail).toContain("Người duyệt");
    expect(items.find(item => item.id === "stuck:stuck")?.urgent).toBe(true);
    expect(items).toHaveLength(5);
  });

  it("calculates batch completion at the job level", () => {
    const items = detectOmissions([], [
      job({ id: "completed", batchId: "batch", complete: true, delivered: true }),
      job({ id: "late", batchId: "batch", units: [unit({ dueAt: ago(2) }), unit({ dueAt: ago(-2) })] }),
    ], NOW, staff, () => false);
    const batch = items.find(item => item.group === "batch");
    expect(batch?.detail).toBe("1/2 đã xong · 1 đang trễ · Người làm");
    expect(batch?.tasks).toEqual([{ id: "late", title: "Kỳ 2026-11" }]);
  });

  it("uses current status timestamps and actual historical approvers and resolvers", () => {
    const tasks = [
      unit({ status: "STUCK", stuckAt: ago(10), events: [event("ops.markStuck", 60), event("ops.resolveStuck", 50, "reviewer")] }),
      unit({ status: "REVIEW", requiresReview: true, submissions: [{ submittedAt: ago(12), approvedAt: null, approvedById: null }] }),
      unit({ status: "SUBMITTED", requiresReview: true, submissions: [
        { submittedAt: ago(28), approvedAt: null, approvedById: null },
        { submittedAt: ago(16), approvedAt: ago(3), approvedById: "manager" },
      ], reverts: [{ revertedAt: ago(24), revertedById: "reviewer" }] }),
    ];
    expect(calculateAging(tasks, NOW)).toEqual(expect.arrayContaining([
      { bucket: "stuck", count: 1, hours: 10 }, { bucket: "review", count: 1, hours: 12 }, { bucket: "waiting", count: 0, hours: null },
    ]));
    expect(reviewerMetrics(tasks, NOW, staff)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "reviewer", pending: 1, qcHours: 4, resolutionHours: 10 }),
      expect.objectContaining({ id: "manager", pendingStuck: 1, qcHours: 13, resolutionHours: null }),
    ]));
  });
});
