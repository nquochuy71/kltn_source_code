import "server-only";
import { acquireCronLock, releaseCronLock } from "@/lib/cron/cron-lock";
import { MisaApiError } from "./misa-client";
import { processMisaQueue } from "./misa-service";

export async function runMisaQueueCronJob(schedulerName?: string) {
  const jobName = "misa-invoice-queue";
  if (process.env.MISA_TEST_ENABLED !== "true") return { status: "SKIPPED" as const, jobName, reason: "MISA_DISABLED" };
  const scheduleKey = new Date().toISOString().slice(0, 16);
  const lock = await acquireCronLock({ jobName, scheduleKey, leaseMinutes: 4, schedulerName });
  if (!lock.acquired) return { status: "SKIPPED" as const, jobName, reason: lock.reason };
  try {
    const result = await processMisaQueue();
    await releaseCronLock({ cronRunId: lock.cronRunId, status: "SUCCESS", updatedCount: result.issued + result.failed,
      scannedCount: result.reconciled, failedCount: result.failed, skippedCount: result.waiting ? 1 : 0 });
    return { status: "SUCCESS" as const, jobName, ...result };
  } catch (error) {
    const errorCode = error instanceof MisaApiError ? error.code : "MISA_QUEUE_WORKER_FAILED";
    await releaseCronLock({ cronRunId: lock.cronRunId, status: "FAILED", errorSummary: errorCode });
    return { status: "FAILED" as const, jobName, errorCode };
  }
}
