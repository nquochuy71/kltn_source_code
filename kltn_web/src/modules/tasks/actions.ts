"use server";

import { readTaskActivity } from "@/modules/ops/task-activity";

import { revalidatePath } from "next/cache";
import type { Prisma, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isDeepStrictEqual } from "node:util";
import { softDeleteTasks } from "./task-deletion";
import { audit } from "@/lib/audit";
import { getActor } from "@/lib/actor";
import { ForbiddenError, ValidationError, toUserMessage } from "@/lib/errors";
import { getSubordinateUserIds, requirePermission, hasEffectivePermission } from "@/lib/rbac";
import {
  getGateConfig,
  getGateTemplateIds,
  isGateEnabledForCategory,
  getStageEnforceGateMap,
} from "@/modules/ops/gate-config";
import { computeGateDone, phaseGateLocked, findAdHocBlockingStep } from "@/modules/ops/parent-status";
import { createAdHocTask } from "./adhoc-service";
import { getTaskHandover } from "./handover-service";
import { writeExecutorAssignment } from "./executor-assignment";
import { ADHOC_JOB } from "./kind";
import { recomputeParentStatus, assertTaskAccess, canApproveQc, updateKanbanTaskStatus } from "@/modules/ops/service";
import { compareSopTasks } from "@/modules/ops/sort-util";
import { scopeUserIds } from "@/lib/scope";
import {
  buildTaskWhere,
  mapToBoardTasks,
  BOARD_TASK_SELECT,
  type TaskQueryOptions,
  type BoardTaskRow,
} from "./query-util";
import type { BoardTask } from "./TaskBoard";
import {
  taskUpdateSchema,
  taskStatusUpdateSchema,
  bulkAssignTasksSchema,
  bulkUpdateDueAtSchema,
  addChecklistItemSchema,
  type CreateAdHocTaskInput,
} from "./validations";

async function requireActor() {
  const a = await getActor();
  if (!a) throw new ForbiddenError("Vui lòng đăng nhập");
  return a;
}

export type ActionResponse<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
};

/// Lấy chi tiết công việc cho Drawer panel
export async function getTaskDetail(id: string): Promise<ActionResponse> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.view");
    const t = await prisma.task.findFirst({
      where: { id, deletedAt: null },
      include: {
        customer: { select: { id: true, name: true, fileCode: true } },
        manager: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
        executor: { select: { id: true, name: true } },
        checklist: {
          include: { customer: { select: { id: true, name: true, fileCode: true } } },
          orderBy: { order: "asc" },
        },
        reverts: {
          orderBy: { revertedAt: "desc" },
        },
        comments: {
          orderBy: { createdAt: "desc" },
          include: { user: { select: { name: true } } },
        },
        children: {
          where: { deletedAt: null },
          orderBy: [{ phase: "asc" }, { templateCode: "asc" }, { createdAt: "asc" }],
          include: {
            assignee: { select: { id: true, name: true } },
            executor: { select: { id: true, name: true } },
            template: { select: { isGate: true, sortOrder: true } },
          },
        },
      },
    });

    if (!t) return { ok: false, error: "Không tìm thấy công việc" };
    if (!await hasEffectivePermission(actor.userId, "tasks.view_all", actor.role)) assertTaskAccess(actor, t, "read", await getSubordinateUserIds(actor.userId));

    const [gateCfg, gateTemplateIds, stageEnforceGateMap, dossier] = await Promise.all([
      getGateConfig(),
      getGateTemplateIds(),
      getStageEnforceGateMap(t.categoryId),
      getTaskHandover(actor, t.id),
    ]);
    const gateEnabled = isGateEnabledForCategory(gateCfg, t.categoryId);
    const gateDone = computeGateDone(
      t.children.map((c) => ({
        phase: c.phase,
        templateId: c.templateId,
        isGate: Boolean(c.isGate || c.template?.isGate),
        requiresReview: c.requiresReview,
        status: c.status,
      })),
      gateTemplateIds
    );

    const lockKey = `lock:${t.customerId}:${t.categoryId}:${t.period}`;
    const isPeriodLocked = !!(await prisma.systemSetting.findUnique({ where: { key: lockKey } }));

    const canAssignTask = await hasEffectivePermission(actor.userId, "tasks.assign", actor.role);
    const steps = t.children.map((c) => {
      const blockedByGate = t.type === ADHOC_JOB ? findAdHocBlockingStep(c.phase ?? 1, t.children)?.title : undefined;
      const isGateLocked = t.type === ADHOC_JOB
        ? Boolean(blockedByGate)
        : gateEnabled && phaseGateLocked(c.phase ?? 1, gateDone, stageEnforceGateMap);
      const isLocked = isPeriodLocked || isGateLocked;

      return {
        id: c.id,
        blockedByGate,
        code: c.templateCode ?? "—",
        templateCode: c.templateCode ?? "",
        sortOrder: t.type === ADHOC_JOB ? c.phase ?? 1 : c.template?.sortOrder ?? 9999,
        createdAt: c.createdAt.toISOString(),
        name: c.title,
        phase: c.phase ?? 1,
        status: c.status,
        requiresReview: c.requiresReview,
        canApproveQc: c.status === "REVIEW" && c.requiresReview && canApproveQc(actor, { ...c, parentTask: t }),
        isGate: c.isGate,
        benchmarkHours: c.benchmarkHours,
        actualHours: c.actualHours,
        startedAt: c.startedAt ? c.startedAt.toISOString() : null,
        completedAt: c.completedAt ? c.completedAt.toISOString() : null,
        dueAt: c.dueAt ? c.dueAt.toISOString() : null,
        isLocked,
        stuckNote: c.stuckNote,
        resolutionNote: c.resolutionNote,
        waitNote: c.waitNote,
        pausedAt: c.pausedAt ? c.pausedAt.toISOString() : null,
        pausedSeconds: c.pausedSeconds,
        hoursCapped: c.hoursCapped,
        customerId: t.customerId ?? "",
        customerName: t.customer?.name ?? "",
        period: c.period ?? t.period ?? "",
        canRevert:
          (c.status === "DONE" || c.status === "SUBMITTED" || c.status === "REVIEW") &&
          (canAssignTask ||
            c.managerId === actor.userId ||
            t.managerId === actor.userId ||


            ((c.assigneeId === actor.userId || t.assigneeId === actor.userId) && (c.executorId ?? c.assigneeId) !== actor.userId)),
        revertReason: c.revertReason,
        executorId: c.executorId ?? c.assigneeId ?? null,
        executorName: c.executor?.name ?? c.assignee?.name ?? null,
        canAssignExecutor: canAssignTask || actor.userId === t.managerId || actor.userId === t.assigneeId,
        isExtra: !c.templateCode,
      };
    });

    steps.sort((a, b) => {
      if (a.phase !== b.phase) return a.phase - b.phase;
      return compareSopTasks(a, b);
    });

    return {
      ok: true,
      data: {
        id: t.id,
        canDelete: await hasEffectivePermission(actor.userId, "tasks.delete", actor.role),
        title: t.title,
        type: t.type,
        period: t.period,
        status: t.status,
        requiresReview: t.requiresReview,
        dueAt: t.dueAt ? t.dueAt.toISOString() : null,
        note: t.note,
        stuckNote: t.stuckNote,
        waitNote: t.waitNote,
        revertReason: t.revertReason,
        revertedAt: t.revertedAt ? t.revertedAt.toISOString() : null,
        customerId: t.customerId,
        customerName: t.customer?.name ?? null,
        customerFileCode: t.customer?.fileCode ?? null,
        managerId: t.managerId,
        assigneeId: t.assigneeId,
        executorId: t.executorId,
        parentTaskId: t.parentTaskId,
        dossier,
        checklist: t.checklist.map((item) => ({
          id: item.id,
          title: item.title,
          done: item.done,
          isRequired: item.isRequired,
          dueAt: item.dueAt ? item.dueAt.toISOString() : null,
          customerId: item.customerId ?? null,
          customerName: item.customer?.name ?? null,
        })),
        comments: t.comments.map((cm) => ({
          id: cm.id,
          body: cm.body,
          createdAt: cm.createdAt.toISOString(),
          user: cm.user,
        })),
        activity: await readTaskActivity([t.id, ...t.children.map((step) => step.id)]),
        reverts: t.reverts.map((r) => ({
          id: r.id,
          revertedAt: r.revertedAt.toISOString(),
          revertReason: r.revertReason,
          revertedById: r.revertedById,
        })),
        steps,
      },
    };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Cập nhật thông tin công việc
export async function updateTask(id: string, fd: FormData): Promise<ActionResponse> {
  try {
    const actor = await requireActor();
    const parsed = taskUpdateSchema.safeParse({
      title: fd.get("title")?.toString(),
      period: fd.get("period")?.toString(),
      dueAt: fd.get("dueAt")?.toString(),
      customerId: fd.get("customerId")?.toString(),
      managerId: fd.get("managerId")?.toString(),
      assigneeId: fd.get("assigneeId")?.toString(),
      note: fd.get("note")?.toString(),
    });

    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
    }

    const { title, period, dueAt, customerId, managerId, assigneeId, note } = parsed.data;

    const data = { title, period, dueAt, managerId, assigneeId, note };
    await prisma.$transaction(async (tx) => {
      const existing = await tx.task.findUniqueOrThrow({ where: { id, deletedAt: null } });
      if (fd.has("customerId") && customerId !== existing.customerId) {
        throw new ValidationError("Không thể thay đổi khách hàng của công việc đã tạo.");
      }
      const changedFields = (Object.keys(data) as Array<keyof typeof data>)
        .filter((field) => data[field] !== undefined && !isDeepStrictEqual(data[field], existing[field]));
      const changesAssignment = changedFields.includes("managerId") || changedFields.includes("assigneeId");
      const children = { parentTaskId: id, deletedAt: null };
      let childChanges = 0;
      if (changedFields.length) {
        await tx.task.update({
          where: { id }, data: { ...data,
            ...(changesAssignment && { executorId: null }),
          },
        });
      }
      for (const field of ["managerId", "assigneeId"] as const) {
        if (data[field] === undefined) continue;
        const value = data[field] || null;
        const different = value === null ? { not: null } : { not: value };
        childChanges += (await tx.task.updateMany({
          where: { ...children, OR: [{ [field]: different }, ...(value === null ? [] : [{ [field]: null }])] },
          data: { [field]: value },
        })).count;
      }
      if (changesAssignment) {
        childChanges += (await tx.task.updateMany({
          where: { ...children, executorId: { not: null }, status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] } },
          data: { executorId: null },
        })).count;
      }
      if (!changedFields.length && !childChanges) return;
      await audit({
        action: "task.update", userId: actor.userId, entityType: "Task", entityId: id,
        detail: { meta: {
          changedFields, childrenChanged: childChanges > 0, title: title ?? existing.title,
          ...(changedFields.includes("period") && { period }),
          ...(changedFields.includes("managerId") && { managerId }),
          ...(changedFields.includes("assigneeId") && { assigneeId }),
          ...(changedFields.includes("dueAt") && { dueAt: dueAt?.toISOString() ?? null }),
        } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/tasks");
    revalidatePath(`/tasks/${id}`);
    revalidatePath("/work");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Cập nhật trạng thái công việc có kiểm tra State Machine & Phân quyền RBAC & Ràng buộc Lý do
export async function updateTaskStatus(id: string, status: TaskStatus, note?: string): Promise<ActionResponse> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.edit");
    await requirePermission(actor.userId, actor.role, "tasks.edit");
    const parsed = taskStatusUpdateSchema.parse({ status, note });
    await updateKanbanTaskStatus(actor, id, parsed.status, parsed.note ?? undefined);
    revalidatePath("/tasks");
    revalidatePath("/tasks/[id]", "page");
    revalidatePath("/work");
    revalidatePath("/work/stuck");
    revalidatePath("/work/review");
    revalidatePath("/work/manager");
    return { ok: true };
  } catch (error) { return { ok: false, error: toUserMessage(error) }; }
}

/// Gán người thực hiện cho 1 bước con
export async function assignExecutor(taskId: string, executorId: string | null): Promise<ActionResponse> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.assign");
    const existing = await prisma.task.findUnique({
      where: { id: taskId, deletedAt: null },
      select: {
        id: true,
        status: true,
        startedAt: true,
        executorId: true,
        parentTaskId: true,
        managerId: true,
        assigneeId: true,
        parentTask: { select: { managerId: true, assigneeId: true } },
      },
    });

    if (!existing) return { ok: false, error: "Không tìm thấy công việc" };

    if (!executorId && (existing.status === "IN_PROGRESS" || existing.startedAt)) {
      return { ok: false, error: "Không thể bỏ nhận hoặc bỏ gán công việc đang được thực hiện (đang bấm giờ)" };
    }

    const taskManagerId = existing.managerId ?? existing.parentTask?.managerId;
    const taskAssigneeId = existing.assigneeId ?? existing.parentTask?.assigneeId;

    const canAssign =
      await hasEffectivePermission(actor.userId, "tasks.assign", actor.role) ||
      taskManagerId === actor.userId ||
      taskAssigneeId === actor.userId;

    if (!canAssign) {
      return { ok: false, error: "Chỉ Quản lý hoặc Phụ trách kỳ mới có quyền gán hoặc đổi người thực hiện" };
    }

    await writeExecutorAssignment(actor.userId, existing, executorId);

    revalidatePath("/tasks");
    if (existing.parentTaskId) revalidatePath(`/tasks/${existing.parentTaskId}`);
    revalidatePath("/work");
    revalidatePath("/work/review");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Giao việc nhanh: Gán 1 người thực hiện cho toàn bộ bước chưa xong của parentTaskId
export async function assignAllSteps(parentTaskId: string, executorId: string): Promise<ActionResponse> {
  try {
    const actor = await requireActor();
    await prisma.$transaction(async (tx) => {
      const result = await tx.task.updateMany({
        where: {
          parentTaskId, deletedAt: null, status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] },
          OR: [{ executorId: null }, { executorId: { not: executorId } }],
        },
        data: { executorId },
      });
      if (!result.count) return;
      await audit({
        action: "task.assign_all_steps", userId: actor.userId, entityType: "Task", entityId: parentTaskId,
        detail: { meta: { executorId, updatedCount: result.count } },
      }, tx);
    });

    revalidatePath("/tasks");
    revalidatePath(`/tasks/${parentTaskId}`);
    revalidatePath("/work");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Thêm bình luận công việc
export async function addTaskComment(taskId: string, fd: FormData): Promise<ActionResponse> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.assign");
    const body = fd.get("body")?.toString().trim();
    if (!body) return { ok: false, error: "Nội dung bình luận không được rỗng" };

    await prisma.taskComment.create({
      data: {
        taskId,
        userId: actor.userId,
        body,
      },
    });

    revalidatePath(`/tasks/${taskId}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Xóa mềm 1 công việc
export async function deleteTask(id: string): Promise<ActionResponse> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.delete");
    const parentIds = await prisma.$transaction(async (tx) => {
      await assertDeleteScope(actor, [id], tx);
      return softDeleteTasks(tx, [id], actor.userId, "task.delete");
    }, { isolationLevel: "Serializable" });
    for (const parentId of parentIds) {
      await recomputeParentStatus(parentId);
      revalidatePath("/tasks/" + parentId);
    }

    revalidatePath("/tasks");
    revalidatePath("/work");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Xóa mềm nhiều công việc
export async function deleteTasks(ids: string[]): Promise<ActionResponse> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.delete");
    const parentIds = await prisma.$transaction(async (tx) => {
      await assertDeleteScope(actor, ids, tx);
      return softDeleteTasks(tx, ids, actor.userId, "task.deleteMany");
    }, { isolationLevel: "Serializable" });
    for (const parentId of parentIds) {
      await recomputeParentStatus(parentId);
      revalidatePath("/tasks/" + parentId);
    }

    revalidatePath("/tasks");
    revalidatePath("/work");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Tải thêm công việc cho cột Kanban (phân trang cục bộ)
export async function loadMoreBoardTasks(options: {
  status: TaskStatus;
  skip: number;
  take?: number;
  query?: TaskQueryOptions;
}): Promise<ActionResponse<{ tasks: BoardTask[]; hasMore: boolean }>> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.view");
    const take = options.take ?? 25;
    const query = options.query ?? {};
    const scopeIds = await hasEffectivePermission(actor.userId, "tasks.view_all", actor.role) ? null : await scopeUserIds(actor.userId, actor.role);

    const baseFilters = buildTaskWhere(query, { id: actor.userId, role: actor.role }, scopeIds);
    const where: Prisma.TaskWhereInput = {
      ...baseFilters,
      status: options.status,
    };

    const orderBy: Prisma.TaskOrderByWithRelationInput =
      options.status === "DONE" || options.status === "SUBMITTED" || options.status === "DELIVERED"
        ? { completedAt: "desc" }
        : { dueAt: "asc" };

    const [rows, total] = await Promise.all([
      prisma.task.findMany({
        where,
        orderBy,
        skip: options.skip,
        take,
        select: BOARD_TASK_SELECT,
      }),
      prisma.task.count({ where }),
    ]);

    const tasks = await mapToBoardTasks(rows as BoardTaskRow[]);
    const hasMore = options.skip + rows.length < total;

    return { ok: true, data: { tasks, hasMore } };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Phân công nhân sự hàng loạt cho nhiều công việc
export async function bulkAssignTasks(taskIds: string[], assigneeId: string): Promise<ActionResponse<{ count: number }>> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.assign");
    if (!await hasEffectivePermission(actor.userId, "tasks.assign", actor.role)) {
      return { ok: false, error: "Bạn không có quyền phân công công việc hàng loạt" };
    }

    const parsed = bulkAssignTasksSchema.safeParse({ taskIds, assigneeId });
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
    }

    const assignee = await prisma.user.findFirst({
      where: { id: parsed.data.assigneeId, deletedAt: null, active: true },
      select: { id: true, name: true },
    });
    if (!assignee) {
      return { ok: false, error: "Nhân viên không tồn tại hoặc đã bị vô hiệu hóa" };
    }

    const count = await prisma.$transaction(async (tx) => {
      const selected = await tx.task.findMany({
        where: { id: { in: parsed.data.taskIds }, deletedAt: null,
          OR: [{ assigneeId: null }, { assigneeId: { not: assignee.id } }] },
        select: { id: true },
      });
      const children = await tx.task.findMany({
        where: { parentTaskId: { in: parsed.data.taskIds }, deletedAt: null, status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] },
          OR: [{ executorId: null }, { executorId: { not: assignee.id } }, { assigneeId: null }, { assigneeId: { not: assignee.id } }] },
        select: { id: true },
      });
      const ids = [...new Set([...selected, ...children].map(({ id }) => id))];
      if (!ids.length) return 0;
      await tx.task.updateMany({ where: { id: { in: selected.map(({ id }) => id) } }, data: { assigneeId: assignee.id } });
      await tx.task.updateMany({ where: { id: { in: children.map(({ id }) => id) } }, data: { executorId: assignee.id, assigneeId: assignee.id } });
      await audit({ action: "task.bulk_assign", userId: actor.userId, entityType: "Task",
        detail: { meta: { updatedCount: ids.length, taskIds: ids.slice(0, 20), assigneeId: assignee.id } } }, tx);
      return ids.length;
    }, { isolationLevel: "Serializable" });

    revalidatePath("/tasks");
    revalidatePath("/work");
    return { ok: true, data: { count } };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Đổi hạn chót hàng loạt cho nhiều công việc
export async function bulkUpdateDueAt(taskIds: string[], dueAt: string): Promise<ActionResponse<{ count: number }>> {
  try {
    const actor = await requireActor();
    await requirePermission(actor.userId, actor.role, "tasks.edit");
    if (!await hasEffectivePermission(actor.userId, "tasks.assign", actor.role)) {
      return { ok: false, error: "Bạn không có quyền thay đổi hạn chót hàng loạt" };
    }

    const parsed = bulkUpdateDueAtSchema.safeParse({ taskIds, dueAt });
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
    }

    const dueDate = new Date(parsed.data.dueAt);

    const count = await prisma.$transaction(async (tx) => {
      const affected = await tx.task.findMany({
        where: { id: { in: parsed.data.taskIds }, deletedAt: null,
          OR: [{ dueAt: null }, { dueAt: { not: dueDate } }] }, select: { id: true },
      });
      if (!affected.length) return 0;
      const ids = affected.map(({ id }) => id);
      const result = await tx.task.updateMany({ where: { id: { in: ids } }, data: { dueAt: dueDate } });
      await audit({ action: "task.bulk_due_date", userId: actor.userId, entityType: "Task",
        detail: { meta: { updatedCount: result.count, taskIds: ids.slice(0, 20), dueAt: dueDate.toISOString() } } }, tx);
      return result.count;
    }, { isolationLevel: "Serializable" });

    revalidatePath("/tasks");
    revalidatePath("/work");
    return { ok: true, data: { count } };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Đánh dấu hoàn thành / chưa hoàn thành 1 mục checklist
export async function toggleChecklistItem(itemId: string, done: boolean): Promise<ActionResponse> {
  try {
    await requireActor();
    await prisma.taskChecklistItem.update({
      where: { id: itemId },
      data: { done },
      select: { id: true },
    });
    revalidatePath("/tasks/[id]", "page");
    revalidatePath("/tasks");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Đặt hoặc hủy hạn chót cho 1 mục checklist
export async function setChecklistDue(itemId: string, dueStr: string): Promise<ActionResponse> {
  try {
    await requireActor();
    const item = await prisma.taskChecklistItem.update({
      where: { id: itemId },
      data: { dueAt: dueStr ? new Date(dueStr) : null },
      select: { taskId: true },
    });
    revalidatePath(`/tasks/${item.taskId}`);
    revalidatePath("/tasks");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Đánh dấu hoàn thành hoặc bỏ chọn tất cả các mục checklist của 1 task
export async function setAllChecklistItems(taskId: string, done: boolean): Promise<ActionResponse> {
  try {
    await requireActor();
    await prisma.taskChecklistItem.updateMany({
      where: { taskId },
      data: { done },
    });
    revalidatePath("/tasks/[id]", "page");
    revalidatePath("/tasks");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Thêm thủ công 1 mục checklist vào task
export async function addChecklistItem(taskId: string, title: string, isRequired = true): Promise<ActionResponse> {
  try {
    await requireActor();
    const parsed = addChecklistItemSchema.safeParse({ taskId, title, isRequired });
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Nội dung mục không hợp lệ" };
    }

    const count = await prisma.taskChecklistItem.count({ where: { taskId: parsed.data.taskId } });
    await prisma.taskChecklistItem.create({
      data: {
        taskId: parsed.data.taskId,
        title: parsed.data.title,
        isRequired: parsed.data.isRequired,
        order: count,
      },
    });
    revalidatePath("/tasks/[id]", "page");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Lấy danh sách các đầu việc chuẩn (TaskTemplate) đang hoạt động cho CatalogPicker
export async function getActiveCatalogItems(): Promise<ActionResponse> {
  try {
    await requireActor();
    const templates = await prisma.taskTemplate.findMany({
      where: { active: true },
      orderBy: [{ groupCode: "asc" }, { sortOrder: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        groupCode: true,
        category: { select: { name: true } },
      },
    });
    const mapped = templates.map((t) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      function: t.groupCode || "Chung",
      serviceLines: t.category?.name ? [t.category.name] : ["Kế toán thuế"],
    }));
    return { ok: true, data: mapped };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Nạp nhiều đầu việc chuẩn từ catalog vào checklist của task
export async function addChecklistFromCatalog(taskId: string, templateIds: string[]): Promise<ActionResponse<{ count: number }>> {
  try {
    await requireActor();
    if (!templateIds.length) return { ok: false, error: "Chưa chọn đầu việc nào" };

    const templates = await prisma.taskTemplate.findMany({
      where: { id: { in: templateIds } },
      select: { id: true, code: true, name: true, isRequiredDefault: true },
    });

    const currentCount = await prisma.taskChecklistItem.count({ where: { taskId } });
    let orderIndex = currentCount;

    for (const t of templates) {
      await prisma.taskChecklistItem.create({
        data: {
          taskId,
          title: `[${t.code}] ${t.name}`,
          isRequired: t.isRequiredDefault,
          order: orderIndex++,
          catalogItemId: t.id,
        },
      });
    }

    revalidatePath(`/tasks/${taskId}`);
    return { ok: true, data: { count: templates.length } };
  } catch (e) {
    return { ok: false, error: toUserMessage(e) };
  }
}

/// Khởi tạo công việc sự vụ (Ad-hoc) linh hoạt
export async function createAdHocTaskAction(input: CreateAdHocTaskInput, attachments?: FormData): Promise<ActionResponse<Awaited<ReturnType<typeof createAdHocTask>>>> {
  try {
    const actor = await requireActor();
    const data = await createAdHocTask(actor, input, undefined, attachments?.getAll("files"));
    revalidatePath("/tasks");
    revalidatePath("/work");

    return { ok: true, data };
  } catch (e) {
    console.error("createAdHocTaskAction error:", e);
    return { ok: false, error: toUserMessage(e) };
  }
}

async function assertDeleteScope(actor: NonNullable<Awaited<ReturnType<typeof getActor>>>, ids: string[], tx: Prisma.TransactionClient) {
  const tasks = await tx.task.findMany({ where: { OR: [{ id: { in: ids } }, { parentTaskId: { in: ids } }], deletedAt: null } });
  if (!ids.every(id => tasks.some(task => task.id === id))) throw new ForbiddenError("Không tìm thấy công việc trong phạm vi quản lý");
  if (await hasEffectivePermission(actor.userId, "tasks.view_all", actor.role)) return;
  const scopeIds = [actor.userId, ...await getSubordinateUserIds(actor.userId)];
  for (const task of tasks) {
    if (![task.managerId, task.assigneeId, task.executorId].some(id => id && scopeIds.includes(id))) throw new ForbiddenError("Công việc không thuộc phạm vi quản lý");
  }
}
