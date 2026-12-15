import { prisma } from "@/lib/db";
import { CronRunStatus } from "@prisma/client";
import type { Actor } from "@/lib/actor";

export const SYSTEM_CRON_ACTOR: Actor = {
  userId: "system-cron-service",
  role: "CEO",
  roles: ["SYSTEM_CRON"],
};

export type AcquireLockInput = {
  jobName: string;
  scheduleKey: string;
  leaseMinutes?: number;
  triggeredBy?: string;
  requestedPeriod?: string;
  dryRun?: boolean;
  schedulerName?: string;
};

export type AcquireLockResult =
  | { acquired: true; cronRunId: string }
  | { acquired: false; reason: "JOB_RUNNING_LOCKED" | "ALREADY_COMPLETED"; cronRunId?: string; message: string };

/**
 * Thử chiếm quyền chạy Job Cron bằng PostgreSQL Transaction (Atomic Lock)
 */
export async function acquireCronLock(input: AcquireLockInput): Promise<AcquireLockResult> {
  const {
    jobName,
    scheduleKey,
    leaseMinutes = 30,
    triggeredBy = "SCHEDULER",
    requestedPeriod,
    dryRun = false,
    schedulerName = "kltn-scheduler",
  } = input;

  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + leaseMinutes * 60 * 1000);

  return await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${jobName}), hashtext(${scheduleKey}))`;
    const existing = await tx.cronRun.findUnique({
      where: { jobName_scheduleKey: { jobName, scheduleKey } },
    });

    if (existing) {
      if (existing.status === "RUNNING") {
        if (existing.leaseExpiresAt > now) {
          return {
            acquired: false,
            reason: "JOB_RUNNING_LOCKED",
            cronRunId: existing.id,
            message: `Job ${jobName} (${scheduleKey}) đang được thực thi bởi tiến trình khác.`,
          };
        }

        // Lock đã hết hạn lease -> Đánh dấu ABANDONED và ghi đè
        await tx.cronRun.update({
          where: { id: existing.id },
          data: {
            status: CronRunStatus.ABANDONED,
            finishedAt: now,
            errorSummary: "Lease timeout expired - system recovered abandoned lock.",
          },
        });
      } else if (existing.status === "SUCCESS" && !existing.dryRun && !dryRun) {
        return {
          acquired: false,
          reason: "ALREADY_COMPLETED",
          cronRunId: existing.id,
          message: `Job ${jobName} (${scheduleKey}) đã hoàn thành trước đó.`,
        };
      }
    }

    // Tạo mới hoặc cập nhật CronRun để chiếm Lock
    const created = await tx.cronRun.upsert({
      where: { jobName_scheduleKey: { jobName, scheduleKey } },
      create: {
        jobName,
        scheduleKey,
        status: CronRunStatus.RUNNING,
        triggeredBy,
        requestedPeriod,
        dryRun,
        schedulerName,
        startedAt: now,
        leaseExpiresAt,
      },
      update: {
        status: CronRunStatus.RUNNING,
        triggeredBy,
        requestedPeriod,
        dryRun,
        schedulerName,
        startedAt: now,
        finishedAt: null,
        leaseExpiresAt,
        errorSummary: null,
        attempt: { increment: 1 },
      },
    });

    return { acquired: true, cronRunId: created.id };
  }, {
    maxWait: 5000,
    timeout: 15000,
  });
}

export type ReleaseLockInput = {
  cronRunId: string;
  status: "SUCCESS" | "FAILED";
  scannedCount?: number;
  createdCount?: number;
  updatedCount?: number;
  skippedCount?: number;
  failedCount?: number;
  errorSummary?: string | null;
};

/**
 * Giải phóng Lock và ghi nhận kết quả thực thi
 */
export async function releaseCronLock(input: ReleaseLockInput) {
  const {
    cronRunId,
    status,
    scannedCount = 0,
    createdCount = 0,
    updatedCount = 0,
    skippedCount = 0,
    failedCount = 0,
    errorSummary = null,
  } = input;

  await prisma.cronRun.update({
    where: { id: cronRunId },
    data: {
      status: status === "SUCCESS" ? CronRunStatus.SUCCESS : CronRunStatus.FAILED,
      finishedAt: new Date(),
      scannedCount,
      createdCount,
      updatedCount,
      skippedCount,
      failedCount,
      errorSummary,
    },
  });
}
