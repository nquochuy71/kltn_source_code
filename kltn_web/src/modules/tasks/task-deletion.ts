import type { Prisma } from "@prisma/client";
import { audit } from "@/lib/audit";

export async function softDeleteTasks(
  tx: Prisma.TransactionClient,
  ids: string[],
  userId: string,
  action: "task.delete" | "task.deleteMany",
) {
  const where = { OR: [{ id: { in: ids } }, { parentTaskId: { in: ids } }], deletedAt: null };
  const snapshots = await tx.task.findMany({
    where, orderBy: { id: "asc" },
    select: { id: true, title: true, period: true, customerId: true, parentTaskId: true },
  });
  if (!snapshots.length) return [];
  const changed = await tx.task.updateMany({
    where: { id: { in: snapshots.map(({ id }) => id) }, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (!changed.count) return [];
  const target = snapshots.find(({ id }) => id === ids[0]);
  await audit({
    action, userId, entityType: "Task", entityId: action === "task.delete" ? ids[0] : null,
    detail: { meta: action === "task.delete"
      ? { title: target?.title ?? null, period: target?.period ?? null, customerId: target?.customerId ?? null, affectedCount: changed.count }
      : { affectedCount: changed.count, taskSample: snapshots.slice(0, 20).map((task) =>
        [task.id, task.period, task.title.slice(0, 36)].join(" · ")) } },
  }, tx);
  const deletedIds = new Set(snapshots.map(({ id }) => id));
  return [...new Set(snapshots.flatMap(({ parentTaskId }) =>
    parentTaskId && !deletedIds.has(parentTaskId) ? [parentTaskId] : []))];
}
