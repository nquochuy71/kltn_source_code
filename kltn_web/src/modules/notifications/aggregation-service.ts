import { getVnDateString } from "@/modules/cron/constants";
import { overdueInvoiceDigestWhere } from "@/modules/finance/invoice-query";
import { prisma } from "@/lib/db";
import { NotificationService } from "./service";
import { hasEffectivePermission } from "@/lib/rbac";
import { publishNotification } from "@/lib/notification-realtime";
import { pushConfiguration } from "./push-devices";
import { webPushConfig } from "./web-push-service";
import { notificationPriority } from "./policy";
import { taskAssignmentAggregateContent } from "./push-content";

export async function flushNotificationAggregates() {
  const rows = await prisma.notificationAggregate.findMany({ where: { dueAt: { lte: new Date() } }, take: 50 });
  for (const row of rows) {
    // Persist the final inbox item and remove its buffer atomically; publish only after commit.
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${row.groupKey})::bigint)`;
      const fresh = await tx.notificationAggregate.findUnique({ where: { id: row.id } });
      if (!fresh || fresh.dueAt > new Date()) return;
      const user = await tx.user.findFirst({ where: { id: fresh.recipientId, active: true, deletedAt: null } });
      const content = fresh.type === "TASK_ASSIGNED" ? taskAssignmentAggregateContent(fresh)
        : { title: fresh.title, body: `Bạn có ${fresh.count} phân công mới cần xem.`, link: fresh.link };
      const notification = user ? await tx.notification.create({ data: { userId: fresh.recipientId, type: fresh.type, ...content, dedupeKey: `aggregate:${fresh.id}`, priority: notificationPriority(fresh.type), pushPending: pushConfiguration().enabled || webPushConfig().enabled } }) : null;
      await tx.notificationAggregate.delete({ where: { id: fresh.id } });
      return notification;
    }).then(notification => { if (notification) publishNotification(notification.userId, notification); });
  }
}

export async function morningTaskDigestJob(dryRun = false) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const end = new Date(`${day}T23:59:59.999+07:00`);
  const tasks = await prisma.task.findMany({ where: { deletedAt: null, parentTaskId: null, dueAt: { lte: end }, status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] }, assigneeId: { not: null } }, select: { id: true, assigneeId: true, title: true } });
  const groups = new Map<string, typeof tasks>();
  for (const task of tasks) groups.set(task.assigneeId!, [...(groups.get(task.assigneeId!) ?? []), task]);
  if (!dryRun) for (const [userId, items] of groups) await NotificationService.emit({ recipientIds: [userId], type: "TASK_DUE_DIGEST", title: `Bạn có ${items.length} công việc tới hạn/quá hạn`, body: items.slice(0, 2).map(t => t.title).join("; "), link: items.length === 1 ? `/tasks/${items[0].id}` : "/notifications/digest?kind=tasks", dedupeKey: `digest:task_due:${day}`, skipAggregation: true });
  return { taskCount: tasks.length, recipientCount: groups.size };
}

export async function invoiceOverdueDigestJob(dryRun = false) {
  if (dryRun) return;

  const day = getVnDateString();
  const now = new Date(`${day}T00:00:00+07:00`);
  const users = await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, role: true } });
  for (const user of users) {
    if (!await hasEffectivePermission(user.id, "finance.view", user.role)) continue;
    const where = await overdueInvoiceDigestWhere({ userId: user.id, role: user.role, permissions: new Set(["finance.view"]) }, now);
    const totals = await prisma.invoice.aggregate({
      where,
      _count: { _all: true },
      _sum: { amount: true, paidAmount: true },
    });
    const count = totals._count._all;
    if (!count) continue;
    const debt = (totals._sum.amount ?? 0n) - (totals._sum.paidAmount ?? 0n);
    await NotificationService.emit({
      recipientIds: [user.id], type: "INVOICE_OVERDUE_DIGEST",
      title: `Có ${count} hóa đơn quá hạn`, body: `Tổng dư nợ: ${debt.toLocaleString("vi-VN")} đ`,
      link: "/notifications/digest?kind=invoices", dedupeKey: `digest:invoice_overdue:${day}`,
    });
  }
}
