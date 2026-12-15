import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { formatAuditLogForDisplay } from "@/lib/audit-catalog";
import { bulkAssignTasks, bulkUpdateDueAt, deleteTasks } from "@/modules/tasks/actions";

const actorId = "audit-003-" + randomUUID();
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: actorId, role: "CEO" } }) }));

it("audits actual bulk task changes and captures deleted titles with a bounded sample", async () => {
  await prisma.user.create({
    data: { id: actorId, name: "Operations audit fixture", email: actorId + "@example.invalid", passwordHash: "fixture", role: "CEO" },
  });
  const taskIds: string[] = [];
  try {
    const parent = await prisma.task.create({ data: { title: "Audit parent", period: "2026-11" } });
    taskIds.push(parent.id);
    const child = await prisma.task.create({ data: { title: "Audit child", period: "2026-11", parentTaskId: parent.id } });
    taskIds.push(child.id);

    expect(await bulkAssignTasks([parent.id], actorId)).toMatchObject({ ok: true, data: { count: 2 } });
    expect(await bulkAssignTasks([parent.id], actorId)).toMatchObject({ ok: true, data: { count: 0 } });
    const dueAt = "2026-11-30T08:00:00.000Z";
    expect(await bulkUpdateDueAt([parent.id], dueAt)).toMatchObject({ ok: true, data: { count: 1 } });
    expect(await bulkUpdateDueAt([parent.id], dueAt)).toMatchObject({ ok: true, data: { count: 0 } });

    expect(await deleteTasks([parent.id])).toMatchObject({ ok: true });
    const logs = await prisma.auditLog.findMany({ where: { userId: actorId } });
    expect(logs.map((log) => log.action).sort()).toEqual(["task.bulk_assign", "task.bulk_due_date", "task.deleteMany"]);
    const deletion = formatAuditLogForDisplay(logs.find((log) => log.action === "task.deleteMany")!);
    expect(deletion.metadata.affectedCount).toBe(2);
    expect(deletion.metadata.taskSample).toEqual(expect.arrayContaining([
      expect.stringContaining("Audit parent"), expect.stringContaining("Audit child"),
    ]));
  } finally {
    await prisma.auditLog.deleteMany({ where: {
      userId: actorId, action: { in: ["task.bulk_assign", "task.bulk_due_date", "task.deleteMany"] },
    } });
    await prisma.task.deleteMany({ where: { id: { in: taskIds } } });
    await prisma.user.delete({ where: { id: actorId } });
  }
});
