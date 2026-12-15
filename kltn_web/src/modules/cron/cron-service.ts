import { reconcileDueContractServices } from "@/modules/contract/service";
import { canReceiveContractNotification } from "@/modules/contract/service";
import { prisma } from "@/lib/db";
import { TaskStatus } from "@prisma/client";
import { acquireCronLock, releaseCronLock, SYSTEM_CRON_ACTOR } from "@/lib/cron/cron-lock";
import { generateMonthlyTasks, runEscalationJob } from "@/modules/ops/service";
import { generateInvoicesFromContracts } from "@/modules/finance/service";
import { notify } from "@/lib/push";
import { withNotificationTransaction } from "@/modules/notifications/service";
import { calendarNotificationRecipientIds } from "@/modules/calendar/notification-recipients";
import { calendarEventPath } from "@/modules/calendar/event-path";
import { isCalendarReminderDue } from "@/modules/calendar/reminder-date";
import { 
  getCronScheduleKey,
  getCurrentMonthPeriod,
  getPreviousMonthPeriod, 
  getVnDateString, 
  contractReminderMilestone,
} from "./constants";

export type CronJobResult = {
  jobName: string;
  scheduleKey: string;
  status: "SUCCESS" | "FAILED" | "SKIPPED";
  dryRun: boolean;
  cronRunId?: string;
  scannedCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  message?: string;
  errorSummary?: string;
};

// ─────────────────────────────────────────────────────────────────────────────
// JOB 1: Sinh công việc định kỳ hàng tháng (Monthly Tasks Generation)
// ─────────────────────────────────────────────────────────────────────────────
export async function runMonthlyTasksCronJob(input: {
  period?: string;
  dryRun?: boolean;
  triggeredBy?: string;
  schedulerName?: string;
}): Promise<CronJobResult> {
  const period = input.period?.trim() || getPreviousMonthPeriod();
  const jobName = "monthly-tasks";
  const dryRun = Boolean(input.dryRun);
  const scheduleKey = getCronScheduleKey(period, dryRun);

  const lock = await acquireCronLock({
    jobName,
    scheduleKey,
    requestedPeriod: period,
    dryRun,
    triggeredBy: input.triggeredBy || "SCHEDULER",
    schedulerName: input.schedulerName,
  });

  if (!lock.acquired) {
    return {
      jobName,
      scheduleKey,
      status: "SKIPPED",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: lock.message,
    };
  }

  try {
    if (dryRun) {
      // Chạy thử dryRun: Quét số liệu dự kiến mà không ghi dữ liệu DB
      const customersCount = await prisma.customer.count({
        where: { deletedAt: null, serviceStatus: "ACTIVE" },
      });
      const activeServicesCount = await prisma.customerService.count({
        where: { status: "ACTIVE", serviceCatalog: { active: true } },
      });

      await releaseCronLock({
        cronRunId: lock.cronRunId,
        status: "SUCCESS",
        scannedCount: customersCount,
        createdCount: activeServicesCount,
        skippedCount: 0,
        failedCount: 0,
      });

      return {
        jobName,
        scheduleKey,
        status: "SUCCESS",
        dryRun: true,
        cronRunId: lock.cronRunId,
        scannedCount: customersCount,
        createdCount: activeServicesCount,
        updatedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        message: `DryRun hoàn tất cho kỳ ${period}: Quét ${customersCount} KH active và ${activeServicesCount} dịch vụ active dự kiến.`,
      };
    }

    // Chạy thật: Thực thi sinh việc bằng engine chuẩn
    const result = await generateMonthlyTasks(SYSTEM_CRON_ACTOR, period);

    await releaseCronLock({
      cronRunId: lock.cronRunId,
      status: "SUCCESS",
      scannedCount: result.created + result.failed,
      createdCount: result.created,
      failedCount: result.failed,
    });

    return {
      jobName,
      scheduleKey,
      status: "SUCCESS",
      dryRun: false,
      cronRunId: lock.cronRunId,
      scannedCount: result.created + result.failed,
      createdCount: result.created,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: result.failed,
      message: `Sinh việc kỳ ${period} thành công: Đã sinh ${result.created} đầu việc (${result.failed} lỗi).`,
    };
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    await releaseCronLock({
      cronRunId: lock.cronRunId,
      status: "FAILED",
      errorSummary: errorMsg,
    });

    return {
      jobName,
      scheduleKey,
      status: "FAILED",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 1,
      errorSummary: errorMsg,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// JOB 1.1: Sinh hóa đơn định kỳ hàng tháng từ Hợp đồng ACTIVE (Monthly Invoices)
// ─────────────────────────────────────────────────────────────────────────────
export async function runMonthlyInvoicesCronJob(input: {
  period?: string;
  dryRun?: boolean;
  triggeredBy?: string;
  schedulerName?: string;
}): Promise<CronJobResult> {
  const period = input.period?.trim() || getCurrentMonthPeriod();
  const jobName = "monthly-invoices";
  const dryRun = Boolean(input.dryRun);
  const scheduleKey = getCronScheduleKey(period, dryRun);

  const lock = await acquireCronLock({
    jobName,
    scheduleKey,
    requestedPeriod: period,
    dryRun,
    triggeredBy: input.triggeredBy || "SCHEDULER",
    schedulerName: input.schedulerName,
  });

  if (!lock.acquired) {
    return {
      jobName,
      scheduleKey,
      status: "SKIPPED",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: lock.message,
    };
  }

  try {
    if (dryRun) {
      const preview = await generateInvoicesFromContracts(period, {
        source: "CRON",
        dryRun: true,
      });

      await releaseCronLock({
        cronRunId: lock.cronRunId,
        status: "SUCCESS",
        scannedCount: preview.scannedCount,
        createdCount: preview.count,
        skippedCount: preview.skippedCount,
        failedCount: preview.failedCount,
      });

      return {
        jobName,
        scheduleKey,
        status: "SUCCESS",
        dryRun: true,
        cronRunId: lock.cronRunId,
        scannedCount: preview.scannedCount,
        createdCount: preview.count,
        updatedCount: 0,
        skippedCount: preview.skippedCount,
        failedCount: preview.failedCount,
        message: `DryRun kỳ ${period}: quét ${preview.scannedCount}, dự kiến tạo ${preview.count}, bỏ qua ${preview.skippedCount}.`,
      };
    }

    const res = await generateInvoicesFromContracts(period, { source: "CRON" });
    const runStatus = res.failedCount > 0 ? "FAILED" : "SUCCESS";
    const errorSummary = res.failedCount > 0
      ? `${res.failedCount} hợp đồng lỗi: ${res.failed.map((item) => `${item.contractCode}: ${item.reason}`).join("; ")}`
      : null;

    await releaseCronLock({
      cronRunId: lock.cronRunId,
      status: runStatus,
      scannedCount: res.scannedCount,
      createdCount: res.count,
      skippedCount: res.skippedCount,
      failedCount: res.failedCount,
      errorSummary,
    });

    return {
      jobName,
      scheduleKey,
      status: runStatus,
      dryRun: false,
      cronRunId: lock.cronRunId,
      scannedCount: res.scannedCount,
      createdCount: res.count,
      updatedCount: 0,
      skippedCount: res.skippedCount,
      failedCount: res.failedCount,
      message: `Tạo nháp theo hợp đồng kỳ ${period}: tạo ${res.count}, bỏ qua ${res.skippedCount}, lỗi ${res.failedCount}.`,
      errorSummary: errorSummary ?? undefined,
    };
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    await releaseCronLock({
      cronRunId: lock.cronRunId,
      status: "FAILED",
      errorSummary: errorMsg,
    });

    return {
      jobName,
      scheduleKey,
      status: "FAILED",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 1,
      errorSummary: errorMsg,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// JOB 2: Leo thang vướng mắc (Stuck Escalation)
// ─────────────────────────────────────────────────────────────────────────────
export async function runStuckEscalationCronJob(input: {
  dryRun?: boolean;
  triggeredBy?: string;
  schedulerName?: string;
}): Promise<CronJobResult> {
  const jobName = "stuck-escalation";
  const vnDateStr = getVnDateString();
  const currentHour = new Date().getHours();
  const dryRun = Boolean(input.dryRun);
  const scheduleKey = getCronScheduleKey(`${vnDateStr}-H${String(currentHour).padStart(2, "0")}`, dryRun);

  const lock = await acquireCronLock({
    jobName,
    scheduleKey,
    dryRun,
    triggeredBy: input.triggeredBy || "SCHEDULER",
    schedulerName: input.schedulerName,
  });

  if (!lock.acquired) {
    return {
      jobName,
      scheduleKey,
      status: "SKIPPED",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: lock.message,
    };
  }

  try {
    if (dryRun) {
      const cutoff = new Date(Date.now() - 4 * 60 * 60 * 1000);
      const stuckCount = await prisma.task.count({
        where: {
          deletedAt: null,
          status: TaskStatus.STUCK,
          stuckLevel: "REVIEWER",
          stuckRemindedAt: { lt: cutoff },
          managerId: { not: null },
        },
      });

      await releaseCronLock({
        cronRunId: lock.cronRunId,
        status: "SUCCESS",
        scannedCount: stuckCount,
        updatedCount: stuckCount,
      });

      return {
        jobName,
        scheduleKey,
        status: "SUCCESS",
        dryRun: true,
        cronRunId: lock.cronRunId,
        scannedCount: stuckCount,
        createdCount: 0,
        updatedCount: stuckCount,
        skippedCount: 0,
        failedCount: 0,
        message: `DryRun hoàn tất: Tìm thấy ${stuckCount} vướng mắc thỏa điều kiện leo thang.`,
      };
    }

    const res = await runEscalationJob();

    await releaseCronLock({
      cronRunId: lock.cronRunId,
      status: "SUCCESS",
      scannedCount: res.escalated,
      updatedCount: res.escalated,
    });

    return {
      jobName,
      scheduleKey,
      status: "SUCCESS",
      dryRun: false,
      cronRunId: lock.cronRunId,
      scannedCount: res.escalated,
      createdCount: 0,
      updatedCount: res.escalated,
      skippedCount: 0,
      failedCount: 0,
      message: `Đã tự động leo thang ${res.escalated} vướng mắc lên cấp Quản lý.`,
    };
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    await releaseCronLock({
      cronRunId: lock.cronRunId,
      status: "FAILED",
      errorSummary: errorMsg,
    });

    return {
      jobName,
      scheduleKey,
      status: "FAILED",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 1,
      errorSummary: errorMsg,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// JOB 3: Nhắc hạn công việc (Task Deadline Reminders)
// ─────────────────────────────────────────────────────────────────────────────
export async function runTaskDeadlineRemindersCronJob(input: {
  dryRun?: boolean;
  triggeredBy?: string;
  schedulerName?: string;
}): Promise<CronJobResult> {
  const jobName = "task-deadline-reminders";
  const dryRun = Boolean(input.dryRun);
  const scheduleKey = getCronScheduleKey(getVnDateString(), dryRun);
  const lock = await acquireCronLock({
    jobName,
    scheduleKey,
    dryRun,
    triggeredBy: input.triggeredBy || "SCHEDULER",
    schedulerName: input.schedulerName,
  });
  const baseResult = {
    jobName,
    scheduleKey,
    dryRun,
    cronRunId: lock.cronRunId,
    scannedCount: 0,
    createdCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    failedCount: 0,
  };

  if (!lock.acquired) {
    return { ...baseResult, status: "SKIPPED", message: lock.message };
  }

  try {
    const { morningTaskDigestJob, invoiceOverdueDigestJob } = await import("@/modules/notifications/aggregation-service");
    const { taskCount, recipientCount } = await morningTaskDigestJob(dryRun);
    await invoiceOverdueDigestJob(dryRun);

    const status = "SUCCESS";
    const createdCount = dryRun ? 0 : recipientCount;
    await releaseCronLock({ cronRunId: lock.cronRunId, status, scannedCount: taskCount, createdCount });
    return {
      ...baseResult,
      status,
      scannedCount: taskCount,
      createdCount,
      message: dryRun
        ? `Có ${taskCount} công việc cần nhắc cho ${recipientCount} người.`
        : `Đã xử lý nhắc hạn cho ${taskCount} công việc của ${recipientCount} người và bản tin hóa đơn quá hạn.`,
    };
  } catch (error: unknown) {
    const errorSummary = error instanceof Error ? error.message : String(error);
    const status = "FAILED";
    await releaseCronLock({ cronRunId: lock.cronRunId, status, failedCount: 1, errorSummary });
    return { ...baseResult, status, failedCount: 1, errorSummary };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// JOB 4: Nhắc rà soát Hợp đồng (Contract Expiration Reminders)
// ─────────────────────────────────────────────────────────────────────────────
export async function runContractRemindersCronJob(input: {
  dryRun?: boolean;
  triggeredBy?: string;
  schedulerName?: string;
}): Promise<CronJobResult> {
  const jobName = "contract-reminders";
  const vnDateStr = getVnDateString();
  const dryRun = Boolean(input.dryRun);
  const scheduleKey = getCronScheduleKey(vnDateStr, dryRun);

  const lock = await acquireCronLock({
    jobName,
    scheduleKey,
    dryRun,
    triggeredBy: input.triggeredBy || "SCHEDULER",
    schedulerName: input.schedulerName,
  });

  if (!lock.acquired) {
    return {
      jobName,
      scheduleKey,
      status: "SKIPPED",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: lock.message,
    };
  }

  try {
    const now = new Date();
    if (!dryRun) await reconcileDueContractServices(now);
    const contracts = await prisma.contract.findMany({
      where: {
        deletedAt: null,
        status: "ACTIVE",
        docType: "HOP_DONG",
        OR: [{ expireAt: { not: null } }, { serviceEndAt: { not: null } }, { terminationDate: { not: null } }],
      },
      select: {
        id: true,
        contractCode: true, customerId: true,
        expireAt: true, serviceEndAt: true, terminationDate: true,
        customer: { select: { name: true, assigneeId: true, managerId: true } },
      },
    });

    const scannedCount = contracts.length;
    let createdNotifications = 0;
    let skippedCount = 0;

    for (const c of contracts) {
      const milestone = contractReminderMilestone(c, now);
      if (!milestone) {
        skippedCount++;
        continue;
      }

      const { daysDiff, endDay } = milestone;
      const creation = await prisma.auditLog.findFirst({ where: { entityType: "Contract", entityId: c.id, action: { in: ["contract.create", "contract.renew"] } }, orderBy: { createdAt: "asc" }, select: { userId: true } });
      const recipients = Array.from(
        new Set([c.customer.assigneeId, c.customer.managerId, creation?.userId].filter(Boolean))
      ) as string[];

      const milestoneLabel = daysDiff < 0 ? `đã hết hạn ${-daysDiff} ngày` : daysDiff === 0 ? "hết hạn hôm nay" : `còn ${daysDiff} ngày hết hạn`;
      const codeLabel = c.contractCode ? `HĐ ${c.contractCode}` : "Hợp đồng";

      for (const userId of recipients) {
        if (!await canReceiveContractNotification(userId, c.customerId)) continue;
        const dedupeKey = `contract_reminder_${c.id}_d${daysDiff}_u${userId}_${endDay}`;
        if (!dryRun) {
          try {
            await notify(userId, {
              title: `📄 Nhắc rà soát Hợp đồng — ${milestoneLabel}`,
              body: `${codeLabel} của khách hàng ${c.customer.name}`,
              link: `/contracts/${c.id}`,
              type: "CONTRACT_EXPIRING",
              dedupeKey,
            });
            createdNotifications++;
          } catch {
            skippedCount++;
          }
        } else {
          createdNotifications++;
        }
      }
    }

    await releaseCronLock({
      cronRunId: lock.cronRunId,
      status: "SUCCESS",
      scannedCount,
      createdCount: createdNotifications,
      skippedCount,
    });

    return {
      jobName,
      scheduleKey,
      status: "SUCCESS",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount,
      createdCount: createdNotifications,
      updatedCount: 0,
      skippedCount,
      failedCount: 0,
      message: `Đã quét ${scannedCount} hợp đồng, tạo ${createdNotifications} thông báo rà soát (${skippedCount} bỏ qua).`,
    };
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    await releaseCronLock({
      cronRunId: lock.cronRunId,
      status: "FAILED",
      errorSummary: errorMsg,
    });

    return {
      jobName,
      scheduleKey,
      status: "FAILED",
      dryRun,
      cronRunId: lock.cronRunId,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 1,
      errorSummary: errorMsg,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// JOB 5: Nhắc sự kiện lịch doanh nghiệp/cá nhân (Calendar Reminders)
// ─────────────────────────────────────────────────────────────────────────────
export async function runCalendarRemindersCronJob(input: {
  dryRun?: boolean;
  triggeredBy?: string;
  schedulerName?: string;
}): Promise<CronJobResult> {
  const jobName = "calendar-reminders";
  const now = new Date();
  const today = getVnDateString(now);
  const dryRun = Boolean(input.dryRun);
  const scheduleKey = getCronScheduleKey(today, dryRun);
  const lock = await acquireCronLock({
    jobName,
    scheduleKey,
    dryRun,
    triggeredBy: input.triggeredBy || "SCHEDULER",
    schedulerName: input.schedulerName,
  });

  if (!lock.acquired) {
    return { jobName, scheduleKey, status: "SKIPPED", dryRun, cronRunId: lock.cronRunId, scannedCount: 0, createdCount: 0, updatedCount: 0, skippedCount: 0, failedCount: 0, message: lock.message };
  }

  let scannedCount = 0;
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  try {
    const todayStart = new Date(`${today}T00:00:00+07:00`);
    const events = await prisma.calendarEvent.findMany({
      where: {
        deletedAt: null, remindedOn: null, remindDaysBefore: { gte: 0 },
        startAt: { lt: new Date(todayStart.getTime() + 366 * 86_400_000) },
        OR: [{ allDay: true, startAt: { gte: todayStart } }, { allDay: false, startAt: { gte: now } }],
      },
      select: { id: true, title: true, startAt: true, scope: true, departmentId: true, ownerId: true, remindDaysBefore: true, remindedOn: true, updatedAt: true },
    });
    scannedCount = events.length;

    for (const event of events) {
      const startDate = getVnDateString(event.startAt);
      if (!isCalendarReminderDue(startDate, event.remindDaysBefore, today, event.remindedOn)) {
        skippedCount++;
        continue;
      }

      if (dryRun) {
        const recipients = await calendarNotificationRecipientIds(event, "reminder");
        createdCount += recipients.length;
        if (!recipients.length) skippedCount++;
        continue;
      }

      const sent = await withNotificationTransaction(async (tx, enqueue) => {
        const recipientIds = await calendarNotificationRecipientIds(event, "reminder", tx);
        if (recipientIds.length === 0) return 0;
        const claimed = await tx.calendarEvent.updateMany({
          where: { id: event.id, deletedAt: null, remindedOn: null, updatedAt: event.updatedAt },
          data: { remindedOn: today },
        });
        if (claimed.count === 0) return 0;
        for (const userId of recipientIds) {
          await enqueue({ data: {
            userId, title: "📅 Nhắc lịch sắp tới", body: `${event.title} — ${startDate}`,
            link: calendarEventPath(event.id), type: "CALENDAR_REMINDER", entityType: "CalendarEvent", entityId: event.id,
            dedupeKey: `calendar_reminder_${event.id}_${event.updatedAt.toISOString()}:${userId}`,
          } });
        }
        return recipientIds.length;
      });
      if (sent === 0) skippedCount++;
      else {
        createdCount += sent;
        updatedCount++;
      }
    }

    await releaseCronLock({ cronRunId: lock.cronRunId, status: "SUCCESS", scannedCount, createdCount, updatedCount, skippedCount });
    return { jobName, scheduleKey, status: "SUCCESS", dryRun, cronRunId: lock.cronRunId, scannedCount, createdCount, updatedCount, skippedCount, failedCount: 0, message: `Đã quét ${scannedCount} sự kiện, gửi ${createdCount} nhắc lịch.` };
  } catch (error: unknown) {
    const errorSummary = error instanceof Error ? error.message : String(error);
    const counts = { scannedCount, createdCount, updatedCount, skippedCount, failedCount: 1, errorSummary };
    await releaseCronLock({ cronRunId: lock.cronRunId, status: "FAILED", ...counts });
    return { jobName, scheduleKey, status: "FAILED", dryRun, cronRunId: lock.cronRunId, ...counts };
  }
}
