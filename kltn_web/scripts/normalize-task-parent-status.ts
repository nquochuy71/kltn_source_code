import { prisma } from "../src/lib/db";
import { deriveParentStatus } from "../src/modules/ops/parent-status";

/** Idempotent backfill: legacy SUBMITTED parents are not evidence of delivery. */
async function main() {
  const apply = process.argv.includes("--apply");
  const parents = await prisma.task.findMany({ where: { deletedAt: null, children: { some: { deletedAt: null } } }, select: { id: true, parentTaskId: true } });
  const map = new Map(parents.map(task => [task.id, task.parentTaskId]));
  const depth = (id: string) => { const seen = new Set<string>(); let current: string | null | undefined = id; while (current && map.has(current)) { if (seen.has(current)) throw new Error("Task hierarchy contains a cycle"); seen.add(current); current = map.get(current); } return seen.size; };
  parents.sort((a, b) => depth(b.id) - depth(a.id));
  let changed = 0;
  for (const parent of parents) {
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${parent.id} FOR UPDATE`;
      const task = await tx.task.findUniqueOrThrow({ where: { id: parent.id }, include: { children: { where: { deletedAt: null }, select: { phase: true, status: true, requiresReview: true } }, handovers: { where: { invalidatedAt: null }, select: { id: true } } } });
      const derived = deriveParentStatus(task.children);
      if (!derived) return false;
      const status = derived === "DONE" && task.handovers.length ? "DELIVERED" : derived;
      if (status === task.status) return false;
      if (apply) {
        if (derived !== "DONE") await tx.taskHandover.updateMany({ where: { taskId: task.id, invalidatedAt: null }, data: { invalidatedAt: new Date() } });
        await tx.task.update({ where: { id: task.id }, data: { status, completedAt: derived === "DONE" ? task.completedAt ?? new Date() : null } });
        await tx.auditLog.create({ data: { action: "tasks.normalizeParentStatus", entityType: "Task", entityId: task.id, detail: `${task.status} -> ${status}` } });
      }
      return true;
    });
    if (result) changed++;
  }
  console.log(JSON.stringify({ mode: apply ? "applied" : "dry-run", checked: parents.length, changed }));
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
