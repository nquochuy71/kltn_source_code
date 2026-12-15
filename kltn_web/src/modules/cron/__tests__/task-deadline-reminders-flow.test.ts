import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  acquireCronLock: vi.fn(),
  releaseCronLock: vi.fn(),
  notify: vi.fn(),
  morningTaskDigestJob: vi.fn(),
  invoiceOverdueDigestJob: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/cron/cron-lock", () => ({
  acquireCronLock: mocks.acquireCronLock,
  releaseCronLock: mocks.releaseCronLock,
}));
vi.mock("@/modules/finance/service", () => ({ generateInvoicesFromContracts: vi.fn() }));
vi.mock("@/modules/ops/service", () => ({ generateMonthlyTasks: vi.fn(), runEscalationJob: vi.fn() }));
vi.mock("@/lib/push", () => ({ notify: mocks.notify }));
vi.mock("@/modules/notifications/aggregation-service", () => ({
  morningTaskDigestJob: mocks.morningTaskDigestJob,
  invoiceOverdueDigestJob: mocks.invoiceOverdueDigestJob,
}));

import { runTaskDeadlineRemindersCronJob } from "../cron-service";
import { getVnDateString } from "../constants";

describe("task deadline reminder orchestration", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.acquireCronLock.mockResolvedValue({ acquired: true, cronRunId: "cron-daily" });
    mocks.morningTaskDigestJob.mockResolvedValue({ taskCount: 3, recipientCount: 2 });
  });

  it("uses the daily lock and runs both digests without per-task notifications", async () => {
    const result = await runTaskDeadlineRemindersCronJob({ schedulerName: "cron-worker" });

    expect(mocks.acquireCronLock).toHaveBeenCalledExactlyOnceWith({
      jobName: "task-deadline-reminders",
      scheduleKey: getVnDateString(),
      dryRun: false,
      triggeredBy: "SCHEDULER",
      schedulerName: "cron-worker",
    });
    expect(mocks.morningTaskDigestJob).toHaveBeenCalledExactlyOnceWith(false);
    expect(mocks.invoiceOverdueDigestJob).toHaveBeenCalledExactlyOnceWith(false);
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.releaseCronLock).toHaveBeenCalledExactlyOnceWith({
      cronRunId: "cron-daily", status: "SUCCESS", scannedCount: 3, createdCount: 2,
    });
    expect(result).toMatchObject({ status: "SUCCESS", scannedCount: 3, createdCount: 2 });
  });

  it("uses a separate dry-run key and passes dry-run to both digests", async () => {
    expect(await runTaskDeadlineRemindersCronJob({ dryRun: true })).toMatchObject({
      status: "SUCCESS", dryRun: true, scannedCount: 3, createdCount: 0,
    });
    expect(mocks.acquireCronLock).toHaveBeenCalledWith(expect.objectContaining({
      scheduleKey: getVnDateString() + ":dry-run",
    }));
    expect(mocks.morningTaskDigestJob).toHaveBeenCalledExactlyOnceWith(true);
    expect(mocks.invoiceOverdueDigestJob).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("skips both digests when the daily run has already completed", async () => {
    mocks.acquireCronLock.mockResolvedValueOnce({
      acquired: false, cronRunId: "cron-daily", reason: "ALREADY_COMPLETED", message: "Already completed",
    });

    expect(await runTaskDeadlineRemindersCronJob({})).toMatchObject({
      status: "SKIPPED", cronRunId: "cron-daily", message: "Already completed",
    });
    expect(mocks.morningTaskDigestJob).not.toHaveBeenCalled();
    expect(mocks.invoiceOverdueDigestJob).not.toHaveBeenCalled();
    expect(mocks.releaseCronLock).not.toHaveBeenCalled();
  });

  it("marks the run failed if the invoice digest fails so it can be retried", async () => {
    mocks.invoiceOverdueDigestJob.mockRejectedValueOnce(new Error("Digest failed"));

    expect(await runTaskDeadlineRemindersCronJob({})).toMatchObject({
      status: "FAILED", failedCount: 1, errorSummary: "Digest failed",
    });
    expect(mocks.releaseCronLock).toHaveBeenCalledExactlyOnceWith({
      cronRunId: "cron-daily", status: "FAILED", failedCount: 1, errorSummary: "Digest failed",
    });
  });
});
