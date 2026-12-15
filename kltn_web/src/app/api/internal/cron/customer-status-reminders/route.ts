import { prisma } from "@/lib/db";
import { notify } from "@/lib/push";
import { formatDate } from "@/lib/format";
import { verifyCronSecret } from "@/lib/cron/cron-auth";
import { customerToday } from "@/modules/crm/status-schema";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const today = new Date(customerToday() + "T00:00:00Z");
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const due = await prisma.customer.findMany({
    where: { serviceStatus: "PAUSED", deletedAt: null, pauseReminderAt: { lt: tomorrow }, pausedUntil: { gte: today } },
    select: { id: true, name: true, fileCode: true, managerId: true, assigneeId: true, pausedUntil: true, pauseReminderAt: true,
      statusHistories: { where: { toStatus: "PAUSED" }, orderBy: { changedAt: "desc" }, take: 1, select: { id: true } } },
  });
  for (const customer of due) {
    const occurrence = customer.statusHistories[0]?.id ?? customer.pauseReminderAt?.toISOString();
    if (!occurrence) continue;
    const dedupeKey = "cron:customer-pause:" + customer.id + ":" + occurrence;
    const recipients = new Set([customer.managerId, customer.assigneeId]);
    for (const userId of recipients) {
      if (!userId) continue;
      const receipt = { action: "customer.pause.reminder", entityType: "Customer", entityId: customer.id, userId, detail: occurrence };
      if (await prisma.auditLog.findFirst({ where: receipt, select: { id: true } })) continue;
      await notify(userId, {
        title: "Nhắc hạn tạm ngưng dịch vụ",
        body: customer.name + (customer.fileCode ? " (" + customer.fileCode + ")" : "") + " hết hạn tạm ngưng vào ngày " + formatDate(customer.pausedUntil) + ".",
        link: "/customers/" + customer.id,
        type: "CUSTOMER_PAUSE_REMINDER",
        dedupeKey,
      });
      if (await prisma.notification.findUnique({ where: { dedupeKey: dedupeKey + ":" + userId }, select: { id: true } })) {
        await prisma.auditLog.create({ data: receipt });
      }
    }
  }
  return Response.json({ customers: due.length });
}
