import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSubordinateUserIds, isTaskWorker } from "@/lib/rbac";
import { isParentJob } from "./kind";

type TaskDetailRecord = {
  id: string;
  type?: string | null;
  managerId?: string | null;
  assigneeId?: string | null;
  executorId?: string | null;
};

export async function getAccessibleTaskDetailIds(
  actor: { userId: string; role: Role },
  tasks: readonly TaskDetailRecord[],
  knownSubordinates?: string[],
): Promise<Set<string>> {
  if (actor.role === "CEO" || tasks.length === 0) return new Set(tasks.map(({ id }) => id));
  const subordinateIds = knownSubordinates ?? await getSubordinateUserIds(actor.userId);
  const allowed = new Set<string>();
  const parentIds: string[] = [];
  for (const task of tasks) {
    const parent = isParentJob(task.type);
    if (isTaskWorker(actor, parent ? { managerId: task.managerId, assigneeId: task.assigneeId } : task, subordinateIds)) allowed.add(task.id);
    else if (parent) parentIds.push(task.id);
  }
  if (parentIds.length) {
    const userIds = [actor.userId, ...subordinateIds];
    const children = await prisma.task.findMany({
      where: { parentTaskId: { in: parentIds }, deletedAt: null,
        OR: [{ executorId: { in: userIds } }, { assigneeId: { in: userIds } }] },
      select: { parentTaskId: true }, distinct: ["parentTaskId"],
    });
    for (const child of children) if (child.parentTaskId) allowed.add(child.parentTaskId);
  }
  return allowed;
}
