import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { ConflictError } from "@/lib/errors";
import type { Task } from "@prisma/client";

type CurrentAssignment = Pick<Task, "id" | "status" | "startedAt" | "executorId" | "parentTaskId" | "managerId" | "assigneeId">;

export async function writeExecutorAssignment(userId: string, current: CurrentAssignment, executorId: string | null, periodKey?: string) {
  await prisma.$transaction(async tx => {
    if (periodKey) {
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended(${periodKey}, 0))) AS lock`;
      if (await tx.systemSetting.findUnique({ where: { key: periodKey } })) {
        throw new ConflictError("Kỳ đã khóa. Vui lòng tải lại.");
      }
    }
    const updated = executorId !== current.executorId ? await tx.task.updateMany({
      where: { id: current.id, status: current.status, startedAt: current.startedAt, executorId: current.executorId,
        parentTaskId: current.parentTaskId, managerId: current.managerId, assigneeId: current.assigneeId, deletedAt: null },
      data: { executorId },
    }) : null;
    if (updated && !updated.count) throw new ConflictError("Công việc đã thay đổi. Vui lòng tải lại.");
    const parent = current.parentTaskId ? await tx.task.updateMany({
      where: { id: current.parentTaskId, executorId: { not: null } }, data: { executorId: null },
    }) : null;
    if (!updated?.count && !parent?.count) return;
    await audit({
      action: "task.assign_executor", userId, entityType: "Task", entityId: current.id,
      detail: { meta: { executorId, parentTaskId: current.parentTaskId } },
    }, tx);
  });
}
