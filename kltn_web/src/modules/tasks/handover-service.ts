import "server-only";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { getSubordinateUserIds } from "@/lib/rbac";
import { assertTaskAccess } from "@/modules/ops/service";
import { deriveParentStatus, isStepComplete } from "@/modules/ops/parent-status";
import { toUserMessage } from "@/lib/errors";
import { completesByQcSubmission } from "./kind";

export const handoverPayload = z.object({ taskId: z.string().min(1), ids: z.array(z.string().min(1)).min(1, "Chọn ít nhất một tài liệu bàn giao"), recipient: z.string().trim().max(250).optional(), note: z.string().trim().max(5000).optional() });

export async function getTaskHandover(actor: Actor, taskId: string) {
  try {
    const task = await prisma.task.findFirst({ where: { id: z.string().min(1).parse(taskId), deletedAt: null }, include: {
      customer: { select: { managerId: true, assigneeId: true, executorId: true } },
      parentTask: { select: { managerId: true, assigneeId: true, executorId: true } },
      children: { where: { deletedAt: null }, select: { phase: true, status: true, requiresReview: true, executorId: true, assigneeId: true } },
      checklist: { select: { isRequired: true, done: true } },
      deliverables: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, include: { attachment: { select: { originalName: true, size: true } } } },
      handovers: { orderBy: { handedOverAt: "desc" }, include: { handedOverBy: { select: { name: true } } } },
    } });
    if (!task) throw new Error("Không tìm thấy công việc");
    assertTaskAccess(actor, task, "read", actor.role === "CEO" ? [] : await getSubordinateUserIds(actor.userId));
    const canManage = actor.role === "CEO" || [task.managerId, task.assigneeId, task.executorId].includes(actor.userId);
    const supportsCustomerHandover = !task.parentTaskId && Boolean(task.customerId);
    const complete = task.children.length ? deriveParentStatus(task.children) === "DONE" : isStepComplete(task);
    return { success: true as const, supportsCustomerHandover, data: {
      status: task.status, requiresReview: task.requiresReview, isParent: !task.parentTaskId,
      canSubmitQc: task.requiresReview && task.executorId === actor.userId &&
        (task.status === "DONE" || (completesByQcSubmission(task.type, task.requiresReview) && task.status === "IN_PROGRESS")),
      canManage, canSubmit: canManage && supportsCustomerHandover && complete && !task.checklist.some(item => item.isRequired && !item.done) && !task.handovers.some(item => !item.invalidatedAt),
      items: task.deliverables.map(item => ({ id: item.id, type: item.type, title: item.title, url: item.url, attachmentId: item.attachmentId, originalName: item.attachment?.originalName ?? null, size: item.attachment?.size ?? null, isLocked: item.isLocked, isFinal: item.isFinal })),
      history: task.handovers.map(item => ({ id: item.id, ids: Array.isArray(item.deliverableIds) ? item.deliverableIds.filter((id): id is string => typeof id === "string") : [], recipient: item.recipient, note: item.note, by: item.handedOverBy.name, at: item.handedOverAt.toISOString(), invalidatedAt: item.invalidatedAt?.toISOString() ?? null })),
    } };
  } catch (error) { return { success: false as const, error: toUserMessage(error) }; }
}

export type TaskHandoverSnapshot = Awaited<ReturnType<typeof getTaskHandover>>;

export async function handoverTaskToCustomer(actor: Actor, input: z.input<typeof handoverPayload>) {
  try {
    const data = handoverPayload.parse(input);
    const ids = [...new Set(data.ids)];
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${data.taskId} FOR UPDATE`;
      const task = await tx.task.findFirst({ where: { id: data.taskId, deletedAt: null } });
      if (!task || task.parentTaskId || !task.customerId) throw new Error("Chỉ nộp bàn giao tại công việc chính có khách hàng");
      if (actor.role !== "CEO" && ![task.assigneeId, task.managerId, task.executorId].includes(actor.userId)) throw new Error("Chỉ người được giao công việc, phụ trách hoặc quản lý được nộp bàn giao");
      await tx.$queryRaw`SELECT id FROM "tasks" WHERE "parentTaskId" = ${task.id} AND "deletedAt" IS NULL FOR UPDATE`;
      const children = await tx.task.findMany({ where: { parentTaskId: task.id, deletedAt: null }, select: { phase: true, status: true, requiresReview: true } });
      const complete = children.length ? deriveParentStatus(children) === "DONE" : isStepComplete(task);
      if (!complete) throw new Error("Chỉ nộp bàn giao sau khi tất cả đầu việc hoàn tất và các bước bắt buộc QC đã được duyệt");
      if (await tx.taskChecklistItem.count({ where: { taskId: task.id, isRequired: true, done: false } })) throw new Error("Checklist bắt buộc của công việc chưa hoàn tất");
      if (await tx.taskHandover.findFirst({ where: { taskId: task.id, invalidatedAt: null } })) throw new Error("Công việc đã được bàn giao khách hàng");
      const items = await tx.taskDeliverable.findMany({ where: { id: { in: ids }, taskId: task.id, deletedAt: null }, include: { attachment: { select: { deletedAt: true } } } });
      if (items.length !== ids.length || items.some(item => item.type === "FILE" ? !item.attachment || item.attachment.deletedAt : !item.url || !/^https?:\/\//i.test(item.url))) throw new Error("Tài liệu bàn giao không hợp lệ hoặc không thuộc công việc này");
      const record = await tx.taskHandover.create({ data: { taskId: task.id, deliverableIds: ids, handedOverById: actor.userId, recipient: data.recipient || null, note: data.note || null } });
      await tx.taskDeliverable.updateMany({ where: { id: { in: ids } }, data: { isLocked: true, isFinal: true } });
      await tx.task.update({ where: { id: task.id }, data: { status: "DELIVERED", completedAt: task.completedAt ?? new Date() } });
      await audit({ userId: actor.userId, action: "tasks.handoverToCustomer", entityType: "Task", entityId: task.id,
        detail: `handover=${record.id}; documents=${ids.length}`, activity: { note: data.note || null, deliverableIds: ids } }, tx);
    });
    revalidatePath("/tasks"); revalidatePath(`/tasks/${data.taskId}`); revalidatePath("/work");
    return { success: true as const };
  } catch (error) { return { success: false as const, error: toUserMessage(error) }; }
}
