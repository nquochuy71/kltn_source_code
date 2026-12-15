import { describe, expect, it } from "vitest";
import { dateWindow, monthWindow, parseDashboardFilters, previousPeriod } from "../filters";
import { calculateKpis, compositeKpi, deadlineStatus, isExecutionUnit, taskBucket, waitIntervals, workloadLabel, workerCompletion } from "../kpi-calculator";
import { ago, event, NOW, unit } from "./fixtures";

describe("manager dashboard KPIs", () => {
  it("keeps ad-hoc standalone and steps, dropping parent containers and empty SOP jobs", () => {
    expect(isExecutionUnit(false, false)).toBe(true);
    expect(isExecutionUnit(true, false)).toBe(false);
    expect(isExecutionUnit(false, true)).toBe(false);
  });

  it("treats DONE pending QC and REVIEW as different open states", () => {
    expect(taskBucket(unit({ status: "DONE", requiresReview: true }))).toBe("awaitingSubmission");
    expect(taskBucket(unit({ status: "REVIEW", requiresReview: true }))).toBe("review");
    expect(taskBucket(unit({ status: "SUBMITTED", requiresReview: true }))).toBe("done");
    expect(taskBucket(unit({ status: "DELIVERED" }))).toBe("done");
  });

  it("uses Vietnam's calendar day for early vs on-time and the stored instant for lateness", () => {
    const due = new Date("2026-11-29T00:05:00+07:00");
    expect(deadlineStatus(due, true, new Date("2026-11-28T23:55:00+07:00"), NOW)).toBe("early");
    expect(deadlineStatus(due, true, new Date("2026-11-29T00:01:00+07:00"), NOW)).toBe("onTime");
    expect(deadlineStatus(due, true, new Date("2026-11-29T00:06:00+07:00"), NOW)).toBe("late");
    expect(deadlineStatus(due, true, null, NOW)).toBe("none");
    expect(deadlineStatus(due, false, null, NOW)).toBe("overdue");
    expect(deadlineStatus(ago(-72), false, null, NOW)).toBe("dueSoon");
  });

  it("keeps worker SLA distinct from QC approval", () => {
    const approval = { submittedAt: ago(12), approvedAt: ago(1), approvedById: "reviewer" };
    const approved = unit({ dueAt: ago(10), status: "SUBMITTED", completedAt: ago(1), requiresReview: true, submissions: [approval] });
    const waiting = { ...approved, status: "REVIEW" as const, submissions: [{ ...approval, approvedAt: null }] };
    const reverted = { ...waiting, status: "TODO" as const, reverts: [{ revertedAt: ago(1), revertedById: "reviewer" }] };
    expect(workerCompletion(waiting).timestamp).toEqual(ago(12));
    expect(workerCompletion(reverted).finished).toBe(false);
    const stats = calculateKpis([approved, waiting, reverted], NOW);
    expect(stats.deadlines).toMatchObject({ late: 1, overdue: 2 });
    expect(stats.workerDeadlines).toMatchObject({ onTime: 2, overdue: 1 });
    expect(stats.workerOtd).toBeCloseTo(200 / 3);
    expect(stats.fpy).toBe(50);
  });

  it("reports active/completed late hours, and counts only overlapping wait as part of delay", () => {
    const active = unit({
      status: "WAITING_DOCS", dueAt: ago(24), waitStartedAt: ago(4),
      events: [event("ops.waitForDocs", 32), event("ops.docsReceived", 21), event("ops.waitForDocs", 4)],
    });
    const completed = unit({ status: "DONE", dueAt: ago(20), completedAt: ago(10) });
    expect(calculateKpis([active, completed], NOW)).toMatchObject({
      activeOverdue: 24, completedLate: 10, waitHours: 15, waitDuringLate: 7, otd: 0,
    });
  });

  it("closes wait intervals at a status change and excludes unobserved historic time", () => {
    const task = unit({ status: "STUCK", events: [event("ops.waitForDocs", 10), event("ops.markStuck", 4)] });
    expect(waitIntervals(task, NOW)).toEqual([[ago(10), ago(4)]]);
    expect(waitIntervals(unit({ status: "IN_PROGRESS", events: [event("ops.waitForDocs", 10)] }), NOW)).toEqual([]);
  });

  it("converts only completed SOP benchmarks and separates timer data quality", () => {
    const stats = calculateKpis([
      unit({ status: "DONE", actualHours: 3, startedAt: ago(4), completedAt: ago(1) }),
      unit({ status: "DONE", actualHours: 8, hoursCapped: true, startedAt: ago(48), completedAt: ago(1) }),
      unit({ status: "DONE", actualHours: 4, completedAt: ago(1) }),
      unit({ source: "adhoc", status: "DONE", benchmarkHours: 15, actualHours: 1, completedAt: ago(1) }),
      unit({ status: "IN_PROGRESS", startedAt: ago(2), pausedSeconds: 3_600 }),
    ], NOW, monthWindow("2026-11"));
    expect(stats).toMatchObject({
      timer: 1, capped: 1, missingTimer: 2, comparable: 1, variance: -1, recorded: 16, running: 1,
      benchmark: 16, earned: 12, earnedInMonth: 12, weighted: 75, remaining: 4, actualToStandard: 75,
    });
  });

  it("excludes before-month or after-month completions from earned hours for attendance", () => {
    const stats = calculateKpis([unit({ status: "DONE", completedAt: new Date("2026-12-01T00:00:00+07:00") })], NOW, monthWindow("2026-11"));
    expect(stats).toMatchObject({ earnedInMonth: 0, earned: 4, weighted: 100 });
  });

  it("separates reopens before a QC submission from FPY decisions", () => {
    const reverts = [{ revertedAt: ago(15), revertedById: "reviewer" }];
    const pending = unit({ status: "REVIEW", requiresReview: true, reverts, submissions: [{ submittedAt: ago(3), approvedAt: null, approvedById: null }] });
    expect(calculateKpis([pending], NOW)).toMatchObject({ fpy: null, rework: 1, qcDecided: 0 });
  });

  it("renormalizes weights with missing samples and leaves idle staff ungraded", () => {
    expect(compositeKpi(0, null, null, null)).toBeNull();
    expect(compositeKpi(1, 100, null, null)).toBe(100);
    expect(compositeKpi(4, 50, 100, null)).toBeCloseTo(55 / 75 * 100);
    expect(compositeKpi(4, 50, 100, 0)).toBeCloseTo(55);
    expect(calculateKpis([], NOW)).toMatchObject({ score: null, fpy: null, otd: null, weighted: null });
  });

  it("classifies workload at the agreed thresholds", () => {
    expect(workloadLabel(73, 100)).toBe("Nhẹ");
    expect(workloadLabel(80, 100)).toBe("Cân bằng");
    expect(workloadLabel(100, 100)).toBe("Cân bằng");
    expect(workloadLabel(101, 100)).toBe("Quá tải");
    expect(workloadLabel(1, 0)).toBe("Quá tải");
    expect(workloadLabel(0, null)).toBeNull();
  });
});

describe("report filters", () => {
  it("defaults to the month in Vietnam and compares across years", () => {
    expect(parseDashboardFilters({}, new Date("2026-12-31T18:00:00Z")).period).toBe("2027-01");
    expect(previousPeriod("2027-01")).toBe("2026-12");
  });

  it("uses a half-open cutoff through the last local day and validates the dates", () => {
    expect(dateWindow("2026-11-29", "2026-11-29")).toEqual({ gte: new Date("2026-11-28T17:00:00Z"), lt: new Date("2026-11-29T17:00:00Z") });
    expect(() => parseDashboardFilters({ mode: "due", from: "2026-02-31", to: "2026-03-01" }, NOW)).toThrow();
    expect(() => parseDashboardFilters({ mode: "due", from: "2026-11-29", to: "2026-11-28" }, NOW)).toThrow();
  });
});
