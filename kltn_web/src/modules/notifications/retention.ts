import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { criticalPrefixes } from "./policy";
const day = 86400000;
export function retentionPredicates(now: Date) {
  const before = (days: number) => new Date(+now - days * day);
  const critical: Prisma.NotificationWhereInput = { OR: [{ priority: { lte: 1 } }, { type: "OTHER" }, ...criticalPrefixes.map(prefix => ({ type: { startsWith: prefix } })), ...["APPROV", "REVIEW", "REJECT", "SECURITY"].map(value => ({ type: { contains: value } }))] };
  const idle: Prisma.NotificationWhereInput = { pushPending: false, pushDeliveries: { none: { status: { in: ["PENDING", "RECEIPT"] } } }, webDeliveries: { none: { status: "PENDING" } } };
  return {
    remove: { ...idle, read: true, AND: [{ OR: [{ readAt: { lt: before(60) } }, { readAt: null, createdAt: { lt: before(60) } }] }, { OR: [{ NOT: critical, createdAt: { lt: before(60) } }, { ...critical, createdAt: { lt: before(180) } }] }] } satisfies Prisma.NotificationWhereInput,
    archive: { ...idle, read: false, createdAt: { lt: before(90) }, NOT: critical } satisfies Prisma.NotificationWhereInput,
    deliveryBefore: before(14),
  };
}

/** Bounded batches and a wall-clock budget keep each scheduler request short; next run continues. */
export async function purgeOldNotificationsJob(now = new Date(), options: { maxBatches?: number; budgetMs?: number; userId?: string } = {}) {
  const predicates = retentionPredicates(now);
  if (options.userId) { Object.assign(predicates.remove, { userId: options.userId }); Object.assign(predicates.archive, { userId: options.userId }); }
  const deadline = Date.now() + (options.budgetMs ?? 20000);
  let deleted = 0, archived = 0, deliveries = 0;
  const maxBatches = options.maxBatches ?? 50;
  for (let batch = 0; batch < maxBatches && Date.now() < deadline; batch++) {
    const result = await prisma.$transaction(async tx => {
      const lock = await tx.$queryRaw<Array<{ acquired: boolean }>>`SELECT pg_try_advisory_xact_lock(hashtext('notifications:purge')::bigint) AS acquired`;
      if (!lock[0]?.acquired) return null;
      const removals = await tx.notification.findMany({ where: predicates.remove, select: { id: true }, take: 1000, orderBy: { createdAt: "asc" } });
      const archives = removals.length ? [] : await tx.notification.findMany({ where: predicates.archive, select: { id: true }, take: 1000, orderBy: { createdAt: "asc" } });
      const ids = [...removals, ...archives].map(item => item.id);
      if (ids.length) await tx.$queryRaw(Prisma.sql`SELECT id FROM notifications WHERE id IN (${Prisma.join(ids)}) FOR UPDATE`);
      if (removals.length) return { deleted: (await tx.notification.deleteMany({ where: { ...predicates.remove, id: { in: ids } } })).count, archived: 0, deliveries: 0 };
      if (archives.length) {
        const rows = await tx.notification.findMany({ where: { ...predicates.archive, id: { in: ids } } });
        await tx.notificationArchive.createMany({ data: rows.map(row => ({ id: row.id, userId: row.userId, createdAt: row.createdAt, archivedAt: now, snapshot: JSON.parse(JSON.stringify(row)) as Prisma.InputJsonValue })), skipDuplicates: true });
        await tx.notification.deleteMany({ where: { id: { in: rows.map(row => row.id) } } });
        return { deleted: 0, archived: rows.length, deliveries: 0 };
      }
      const terminal = { status: { in: ["SENT", "CANCELLED"] }, updatedAt: { lt: predicates.deliveryBefore }, ...(options.userId ? { notification: { userId: options.userId } } : {}) };
      const mobile = await tx.mobilePushDelivery.findMany({ where: terminal, select: { id: true }, take: 1000 });
      const web = mobile.length ? [] : await tx.webPushDelivery.findMany({ where: terminal, select: { id: true }, take: 1000 });
      const count = mobile.length ? (await tx.mobilePushDelivery.deleteMany({ where: { ...terminal, id: { in: mobile.map(d => d.id) } } })).count : (await tx.webPushDelivery.deleteMany({ where: { ...terminal, id: { in: web.map(d => d.id) } } })).count;
      return { deleted: 0, archived: 0, deliveries: count };
    });
    if (!result || !(result.deleted + result.archived + result.deliveries)) break;
    deleted += result.deleted; archived += result.archived; deliveries += result.deliveries;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  return { deleted, archived, deliveries };
}
