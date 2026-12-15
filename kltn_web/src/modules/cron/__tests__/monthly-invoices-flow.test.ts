import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  acquireCronLock: vi.fn(),
  releaseCronLock: vi.fn(),
  generateInvoices: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/cron/cron-lock", () => ({
  SYSTEM_CRON_ACTOR: { userId: "system-cron-service", role: "CEO", roles: ["SYSTEM_CRON"] },
  acquireCronLock: mocks.acquireCronLock,
  releaseCronLock: mocks.releaseCronLock,
}));
vi.mock("@/modules/finance/service", () => ({
  generateInvoicesFromContracts: mocks.generateInvoices,
}));
vi.mock("@/modules/ops/service", () => ({
  generateMonthlyTasks: vi.fn(),
  runEscalationJob: vi.fn(),
}));
vi.mock("@/lib/push", () => ({ notify: vi.fn() }));

import { runMonthlyInvoicesCronJob } from "../cron-service";

describe("monthly invoice cron orchestration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.acquireCronLock.mockResolvedValue({ acquired: true, cronRunId: "cron-1" });
    mocks.releaseCronLock.mockResolvedValue(undefined);
    mocks.generateInvoices.mockResolvedValue({
      count: 1,
      scannedCount: 2,
      skippedCount: 1,
      failedCount: 0,
      created: [{ contractId: "contract-1" }],
      skipped: [{ contractId: "contract-2" }],
      failed: [],
    });
  });

  it("keeps dry-run separate from the real monthly lock and performs no real generation", async () => {
    const result = await runMonthlyInvoicesCronJob({
      period: "2026-09",
      dryRun: true,
      schedulerName: "test-suite",
    });

    expect(mocks.acquireCronLock).toHaveBeenCalledWith(expect.objectContaining({
      jobName: "monthly-invoices",
      scheduleKey: "2026-09:dry-run",
      requestedPeriod: "2026-09",
      dryRun: true,
    }));
    expect(mocks.generateInvoices).toHaveBeenCalledWith("2026-09", {
      source: "CRON",
      dryRun: true,
    });
    expect(result).toMatchObject({ status: "SUCCESS", dryRun: true, createdCount: 1 });
  });

  it("returns skipped without invoking the engine when the period is already locked", async () => {
    mocks.acquireCronLock.mockResolvedValue({
      acquired: false,
      reason: "ALREADY_COMPLETED",
      cronRunId: "cron-existing",
      message: "already completed",
    });

    const result = await runMonthlyInvoicesCronJob({ period: "2026-09" });

    expect(result).toMatchObject({ status: "SKIPPED", cronRunId: "cron-existing" });
    expect(mocks.generateInvoices).not.toHaveBeenCalled();
    expect(mocks.releaseCronLock).not.toHaveBeenCalled();
  });

  it("marks a partial batch failure as failed so the period can be retried", async () => {
    mocks.generateInvoices.mockResolvedValue({
      count: 1,
      scannedCount: 2,
      skippedCount: 0,
      failedCount: 1,
      created: [{ contractId: "contract-1" }],
      skipped: [],
      failed: [{ contractCode: "HD-002", reason: "write failed" }],
    });

    const result = await runMonthlyInvoicesCronJob({ period: "2026-09" });

    expect(result).toMatchObject({
      status: "FAILED",
      createdCount: 1,
      failedCount: 1,
    });
    expect(mocks.releaseCronLock).toHaveBeenCalledWith(expect.objectContaining({
      cronRunId: "cron-1",
      status: "FAILED",
      scannedCount: 2,
      createdCount: 1,
      failedCount: 1,
      errorSummary: expect.stringContaining("HD-002"),
    }));
  });

  it("releases the lock as failed when the generation engine throws", async () => {
    mocks.generateInvoices.mockRejectedValue(new Error("engine unavailable"));

    const result = await runMonthlyInvoicesCronJob({ period: "2026-09" });

    expect(result).toMatchObject({
      status: "FAILED",
      failedCount: 1,
      errorSummary: "engine unavailable",
    });
    expect(mocks.releaseCronLock).toHaveBeenCalledWith(expect.objectContaining({
      cronRunId: "cron-1",
      status: "FAILED",
      errorSummary: "engine unavailable",
    }));
  });
});
