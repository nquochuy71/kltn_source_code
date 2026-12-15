"use server";

import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  generateMonthlyTasks,
  generateTasksForCustomer,
  generateJobForCustomer,
  startTask,
  pauseTask,
  resumeTask,
  waitForDocs,
  docsReceived,
  completeTask,
  markStuck,
  escalateStuck,
  resolveStuck,
  runEscalationJob,
  approveGateTask,
  getQcReviewSnapshot,
  isPeriodLocked,
  unlockPeriod,
  recomputeParentStatus,
  getGateConfig,
  setGateEnabled,
  setCategoryGateEnabled,
  revertTask,
  toggleChecklistItem,
  deleteChecklistItem,
  getTaskDetailFull,
  addTaskComment,
  updateKanbanTaskStatus,
  submitTaskForReview,
  getTaskDeliverablesRollUp,
  updateTaskDetail,
  assertTaskAccess,
} from "./service";
import { toUserMessage } from "@/lib/errors";
import { Role } from "@prisma/client";
import { getActor as getLibActor } from "@/lib/actor";
import { canManageCustomerRecord, hasEffectivePermission, getSubordinateUserIds } from "@/lib/rbac";
import { managerDashboardAccess } from "./manager-dashboard/access";
import { dashboardServiceScope } from "./manager-dashboard/missing-sop";
import { getTaskHandover } from "@/modules/tasks/handover-service";

// Helper to ensure authenticated actor
async function getActor() {
  const actor = await getLibActor();
  if (!actor) {
    throw new Error("Chưa đăng nhập");
  }
  return actor;
}

async function canConfigureOperations(actor: Awaited<ReturnType<typeof getActor>>) {
  return (
    actor.roles.includes("CEO") ||
    (await hasEffectivePermission(actor.userId, "tasks.configure", actor.role))
  );
}

/**
 * Sinh công việc tự động hàng kỳ cho toàn bộ khách hàng hoạt động
 */
export async function generateMonthlyTasksAction(period: string) {
  try {
    const actor = await getActor();
    const result = await generateMonthlyTasks(actor, period);
    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true, data: result };
  } catch (error) {
    console.error("Error in generateMonthlyTasksAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Sinh công việc cho một khách hàng cụ thể trong một kỳ
 */
export async function generateTasksForCustomerAction(customerId: string, period: string) {
  try {
    const actor = await getActor();
    const result = await generateTasksForCustomer(actor, customerId, period);
    revalidatePath(`/customers/${customerId}`);
    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true, data: result };
  } catch (error) {
    console.error("Error in generateTasksForCustomerAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Sinh công việc cho một dịch vụ khách hàng cụ thể trong một kỳ
 */
export async function generateTasksForServiceAction(customerServiceId: string, period: string, origin: "customer" | "dashboard" = "customer") {
  try {
    const input = z.object({
      customerServiceId: z.string().trim().min(1).max(128),
      period: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
      origin: z.enum(["customer", "dashboard"]),
    }).safeParse({ customerServiceId, period, origin });
    if (!input.success) return { success: false, error: "Mã dịch vụ hoặc kỳ không hợp lệ." };
    customerServiceId = input.data.customerServiceId;
    const actor = await getActor();
    const dashboardScope = origin === "dashboard" ? await managerDashboardAccess(actor) : undefined;
    const cs = await prisma.customerService.findFirst({
      where: { id: customerServiceId, ...(dashboardScope ? dashboardServiceScope(dashboardScope.ids) : {}) },
      select: { customerId: true, customer: { select: { managerId: true, assigneeId: true, deletedAt: true } } },
    });
    if (!cs || cs.customer.deletedAt || !dashboardScope && !await canManageCustomerRecord(actor, cs.customer)) {
      return { success: false, error: "Không tìm thấy dịch vụ trong phạm vi được phép." };
    }
    const count = await generateJobForCustomer(customerServiceId, period, actor, undefined, [], [], dashboardScope);
    if (dashboardScope && !count) return { success: false, error: "Dịch vụ đã được xử lý hoặc đã thay đổi điều kiện sinh việc. Hãy tải lại dashboard." };
    if (count) await auditBestEffort({
      userId: actor.userId, action: "ops.generateForService", entityType: "CustomerService", entityId: customerServiceId,
      detail: { meta: { customerId: cs.customerId, period, created: count } },
    });
    revalidatePath(`/customers/${cs.customerId}`);
    revalidatePath("/work");
    revalidatePath("/work/manager");
    revalidatePath("/tasks");
    return { success: true, data: { created: count } };
  } catch (error) {
    console.error("Error in generateTasksForServiceAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Lấy tất cả danh mục quy trình (TaskCategory)
 */
export async function getTaskCategoriesAction() {
  try {
    const categories = await prisma.taskCategory.findMany({
      orderBy: { order: "asc" },
    });
    return { success: true, data: categories };
  } catch (error) {
    console.error("Error in getTaskCategoriesAction:", error);
    return { success: false, error: "Không thể lấy danh sách danh mục quy trình" };
  }
}

/**
 * Lưu/Cập nhật danh mục quy trình (TaskCategory)
 */
export async function saveTaskCategoryAction(
  id: string | null,
  data: { name: string; code: string; order?: number; active?: boolean }
) {
  try {
    const actor = await getActor();
    if (!(await canConfigureOperations(actor))) {
      return { success: false, error: "Bạn không có quyền thực hiện thao tác này" };
    }

    const payload = {
      name: data.name,
      code: data.code.toUpperCase(),
      order: data.order ?? 0,
      active: data.active ?? true,
    };

    const result = await prisma.$transaction(async (tx) => {
      const current = id ? await tx.taskCategory.findUniqueOrThrow({ where: { id } }) : null;
      if (current && (Object.keys(payload) as Array<keyof typeof payload>)
        .every((key) => isDeepStrictEqual(current[key], payload[key]))) return current;
      const record = id
        ? await tx.taskCategory.update({ where: { id }, data: payload })
        : await tx.taskCategory.create({ data: payload });
      await audit({
        action: id ? "ops.category.update" : "ops.category.create",
        userId: actor.userId, entityType: "TaskCategory", entityId: record.id,
        detail: { meta: { code: record.code, name: record.name, active: record.active } },
      }, tx);
      return record;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/settings/sop");
    revalidatePath("/settings/services");
    return { success: true, data: result };
  } catch (error) {
    console.error("Error in saveTaskCategoryAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Lấy các Giai đoạn (TaskStage) thuộc một Danh mục quy trình
 */
export async function getTaskStagesAction(categoryId: string) {
  try {
    const stages = await prisma.taskStage.findMany({
      where: { categoryId },
      orderBy: { order: "asc" },
    });
    return { success: true, data: stages };
  } catch (error) {
    console.error("Error in getTaskStagesAction:", error);
    return { success: false, error: "Không thể lấy danh sách giai đoạn" };
  }
}

/**
 * Lưu/Cập nhật Giai đoạn (TaskStage)
 */
export async function saveTaskStageAction(
  id: string | null,
  data: { name: string; order?: number; active?: boolean; enforcePrevGate?: boolean; categoryId: string }
) {
  try {
    const actor = await getActor();
    if (!(await canConfigureOperations(actor))) {
      return { success: false, error: "Bạn không có quyền thực hiện thao tác này" };
    }

    const payload = {
      name: data.name,
      order: data.order ?? 0,
      active: data.active ?? true,
      enforcePrevGate: data.enforcePrevGate ?? true,
      categoryId: data.categoryId,
    };

    const result = await prisma.$transaction(async (tx) => {
      const current = id ? await tx.taskStage.findUniqueOrThrow({ where: { id } }) : null;
      if (current && (Object.keys(payload) as Array<keyof typeof payload>)
        .every((key) => isDeepStrictEqual(current[key], payload[key]))) return current;
      const record = id
        ? await tx.taskStage.update({ where: { id }, data: payload })
        : await tx.taskStage.create({ data: payload });
      await audit({
        action: id ? "ops.stage.update" : "ops.stage.create",
        userId: actor.userId, entityType: "TaskStage", entityId: record.id,
        detail: { meta: { categoryId: record.categoryId, name: record.name, order: record.order, enforcePrevGate: record.enforcePrevGate, active: record.active } },
      }, tx);
      return record;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/settings/sop");
    revalidatePath("/settings/services");
    return { success: true, data: result };
  } catch (error) {
    console.error("Error in saveTaskStageAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Gạt nhanh Bật/Tắt khóa Gate của GĐ trước cho một Giai đoạn
 */
export async function toggleStageEnforceGateAction(stageId: string, enforcePrevGate: boolean) {
  try {
    const actor = await getActor();
    if (!(await canConfigureOperations(actor))) {
      return { success: false, error: "Bạn không có quyền thực hiện thao tác này" };
    }

    const stage = await prisma.$transaction(async (tx) => {
      const current = await tx.taskStage.findUniqueOrThrow({ where: { id: stageId } });
      if (current.enforcePrevGate === enforcePrevGate) return current;
      const saved = await tx.taskStage.update({ where: { id: stageId }, data: { enforcePrevGate } });
      await audit({
        action: "ops.stage.toggleEnforceGate", userId: actor.userId, entityType: "TaskStage", entityId: stageId,
        detail: { meta: { name: saved.name, categoryId: saved.categoryId, enforcePrevGate } },
      }, tx);
      return saved;
    }, { isolationLevel: "Serializable" });

    revalidatePath("/settings/sop");
    revalidatePath("/settings/services");
    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true, data: stage };
  } catch (error) {
    console.error("Error in toggleStageEnforceGateAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Lấy danh sách Đầu việc chuẩn (TaskTemplate) thuộc một Giai đoạn
 */
export async function getTaskTemplatesAction(stageId: string) {
  try {
    const templates = await prisma.taskTemplate.findMany({
      where: { stageId },
      orderBy: { sortOrder: "asc" },
    });
    return { success: true, data: templates };
  } catch (error) {
    console.error("Error in getTaskTemplatesAction:", error);
    return { success: false, error: "Không thể lấy danh sách đầu việc chuẩn" };
  }
}

/**
 * Lưu/Cập nhật Đầu việc chuẩn (TaskTemplate)
 */
export async function saveTaskTemplateAction(
  id: string | null,
  data: {
    code: string;
    name: string;
    groupCode: string;
    stageId: string;
    categoryId: string;
    isRequiredDefault?: boolean;
    isGate?: boolean;
    benchmarkHours?: number;
    appliesWhen?: string;
    sortOrder?: number;
    active?: boolean;
    deadlineOffset?: number | null;
    deadlineBase?: string | null;
    performerRole?: string | null;
    requiresReview?: boolean;
  }
) {
  try {
    const actor = await getActor();
    if (!(await canConfigureOperations(actor))) {
      return { success: false, error: "Bạn không có quyền thực hiện thao tác này" };
    }

    const payload = {
      code: data.code.toUpperCase(),
      name: data.name,
      groupCode: data.groupCode.toUpperCase(),
      stageId: data.stageId,
      categoryId: data.categoryId,
      isRequiredDefault: data.isRequiredDefault ?? true,
      isGate: data.isGate ?? false,
      benchmarkHours: data.benchmarkHours ?? 1.0,
      appliesWhen: data.appliesWhen ?? "always",
      sortOrder: data.sortOrder ?? 0,
      active: data.active ?? true,
      deadlineOffset: data.deadlineOffset !== undefined ? data.deadlineOffset : null,
      deadlineBase: data.deadlineBase !== undefined ? data.deadlineBase : null,
      performerRole: data.performerRole !== undefined ? data.performerRole : null,
      requiresReview: data.requiresReview ?? false,
    };

    const result = await prisma.$transaction(async (tx) => {
      const current = id ? await tx.taskTemplate.findUniqueOrThrow({ where: { id } }) : null;
      if (current && (Object.keys(payload) as Array<keyof typeof payload>)
        .every((key) => isDeepStrictEqual(current[key], payload[key]))) return current;
      const record = id
        ? await tx.taskTemplate.update({ where: { id }, data: payload })
        : await tx.taskTemplate.create({ data: payload });
      await audit({
        action: id ? "ops.template.update" : "ops.template.create",
        userId: actor.userId, entityType: "TaskTemplate", entityId: record.id,
        detail: { meta: { stageId: record.stageId, title: record.name, isGate: record.isGate, active: record.active } },
      }, tx);
      return record;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/settings/sop");
    revalidatePath("/settings/services");
    return { success: true, data: result };
  } catch (error) {
    console.error("Error in saveTaskTemplateAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TASK LIFECYCLE ACTIONS — Quản lý trạng thái công việc
// ─────────────────────────────────────────────────────────────────────────────

// Trạng thái con làm thay đổi cả cha: làm mới bảng, trang chi tiết và các hàng chờ.
function revalidateTaskLifecycleViews() {
  revalidatePath("/tasks");
  revalidatePath("/tasks/[id]", "page");
  revalidatePath("/work");
  revalidatePath("/work/stuck");
  revalidatePath("/work/review");
  revalidatePath("/work/manager");
}

/** Bắt đầu làm việc — chuyển trạng thái sang IN_PROGRESS */
export async function startTaskAction(taskId: string) {
  try {
    const actor = await getActor();
    await startTask(actor, taskId);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Tạm dừng công việc */
export async function pauseTaskAction(taskId: string) {
  try {
    const actor = await getActor();
    await pauseTask(actor, taskId);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Tiếp tục làm việc */
export async function resumeTaskAction(taskId: string) {
  try {
    const actor = await getActor();
    await resumeTask(actor, taskId);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Chuyển sang "Chờ tài liệu KH" — ghi chú lý do chờ */
export async function waitForDocsAction(taskId: string, waitNote?: string) {
  try {
    const actor = await getActor();
    await waitForDocs(actor, taskId, waitNote);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Xác nhận "KH đã cung cấp tài liệu" — chuyển về IN_PROGRESS */
export async function docsReceivedAction(taskId: string) {
  try {
    const actor = await getActor();
    await docsReceived(actor, taskId);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Hoàn thành công việc — kiểm tra checklist bắt buộc, prerequisite, gate và chốt actualHours */
export async function completeTaskAction(
  taskId: string,
  note?: string,
  actualHours?: number | null
) {
  try {
    const actor = await getActor();
    await completeTask(actor, taskId, note, actualHours);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Nộp task QC cùng danh sách deliverable được chọn và ghi chú bàn giao. */
export async function submitForReviewAction(taskId: string, deliverableIds: string[] = [], submissionNote?: string) {
  try {
    const actor = await getActor();
    await submitTaskForReview(actor, taskId, deliverableIds.length ? deliverableIds : undefined, submissionNote);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

export async function getTaskDeliverablesRollUpAction(parentTaskId: string) {
  try {
    const actor = await getActor();
    return { success: true, data: await getTaskDeliverablesRollUp(actor, parentTaskId) };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// STUCK ESCALATION ACTIONS — Báo cáo & Xử lý vướng mắc (Bước 4.3)
// ─────────────────────────────────────────────────────────────────────────────

/** Báo vướng mắc — chuyển STUCK, gửi thông báo leo thang nấc 1 (Reviewer hoặc Manager) */
export async function markStuckAction(taskId: string, note: string) {
  try {
    const actor = await getActor();
    await markStuck(actor, taskId, note);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Chuyển vướng mắc lên MANAGER (Reviewer không xử lý được / thủ công leo thang) */
export async function escalateStuckAction(taskId: string) {
  try {
    const actor = await getActor();
    await escalateStuck(actor, taskId);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Quản lý/Reviewer ghi hướng xử lý → gỡ vướng mắc, chuyển về IN_PROGRESS */
export async function resolveStuckAction(taskId: string, resolutionNote: string) {
  try {
    const actor = await getActor();
    await resolveStuck(actor, taskId, resolutionNote);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** [Cron / Internal API] Tự động leo thang các vướng mắc quá 4 giờ chưa xử lý */
export async function runEscalationJobAction() {
  try {
    const actor = await getActor();
    if (actor.role !== Role.CEO && actor.role !== Role.MANAGER) {
      return { success: false, error: "Không có quyền chạy job leo thang" };
    }
    const result = await runEscalationJob();
    return { success: true, data: result };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// GATE LOCK ACTIONS — Cửa khóa & Khóa dữ liệu kỳ vận hành (Bước 4.4)
// ─────────────────────────────────────────────────────────────────────────────

/** Phê duyệt bước Cửa khóa (isGate) — chuyển sang SUBMITTED và tự khóa kỳ nếu đủ điều kiện */
export async function approveGateTaskAction(taskId: string, note?: string, submissionId?: string) {
  try {
    const actor = await getActor();
    const input = z.object({ taskId: z.string().min(1), note: z.string().optional(), submissionId: z.string().min(1).optional() }).parse({ taskId, note, submissionId });
    await approveGateTask(actor, input.taskId, input.note, input.submissionId);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

export async function getQcReviewSnapshotAction(taskId: string) {
  try {
    const actor = await getActor();
    const id = z.string().min(1).parse(taskId);
    return { success: true as const, data: await getQcReviewSnapshot(actor, id) };
  } catch (error) {
    return { success: false as const, error: toUserMessage(error) };
  }
}

/** Kiểm tra kỳ vận hành có bị khóa không */
export async function isPeriodLockedAction(
  customerId: string,
  categoryId: string,
  period: string
) {
  try {
    const locked = await isPeriodLocked(customerId, categoryId, period);
    return { success: true, data: { locked } };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Mở khóa kỳ vận hành khẩn cấp (chỉ CEO) */
export async function unlockPeriodAction(
  customerId: string,
  categoryId: string,
  period: string,
  reason: string
) {
  try {
    const actor = await getActor();
    await unlockPeriod(actor, customerId, categoryId, period, reason);
    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Tái tính trạng thái task cha thủ công (admin / debug) */
export async function recomputeParentStatusAction(parentTaskId: string) {
  try {
    const actor = await getActor();
    if (actor.role !== Role.CEO && actor.role !== Role.MANAGER) {
      return { success: false, error: "Không có quyền" };
    }
    await recomputeParentStatus(parentTaskId);
    revalidatePath("/work");
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Lấy cấu hình Gate hiện tại */
export async function getGateConfigAction() {
  try {
    const cfg = await getGateConfig();
    return { success: true, data: cfg };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

import { audit, auditBestEffort } from "@/lib/audit";
import { softDeleteTasks } from "@/modules/tasks/task-deletion";
import { isDeepStrictEqual } from "node:util";

/** Bật/tắt cơ chế Gate toàn hệ thống */
export async function setGateEnabledAction(enabled: boolean) {
  try {
    const actor = await getActor();
    if (!(await canConfigureOperations(actor))) {
      return { success: false, error: "Không có quyền cấu hình Gate" };
    }
    await setGateEnabled(enabled);
    await audit({
      userId: actor.userId,
      action: "ops.setGateEnabled",
      entityType: "SystemSetting",
      entityId: "gate.enabled",
      detail: `Cấu hình Gate: ${enabled}`,
    });
    revalidatePath("/settings/sop");
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Bật/tắt Gate riêng cho một danh mục */
export async function setCategoryGateEnabledAction(
  categoryId: string,
  enabled: boolean | null
) {
  try {
    const actor = await getActor();
    if (!(await canConfigureOperations(actor))) {
      return { success: false, error: "Không có quyền cấu hình Gate" };
    }
    await setCategoryGateEnabled(categoryId, enabled);
    await audit({
      userId: actor.userId,
      action: "ops.setCategoryGateEnabled",
      entityType: "SystemSetting",
      entityId: `gate.perCategory:${categoryId}`,
      detail: `Cấu hình Gate danh mục ${categoryId}: ${enabled === null ? "Mặc định" : enabled}`,
    });
    revalidatePath("/settings/sop");
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Hoàn tác công việc khi QC kiểm tra không đạt yêu cầu */
export async function revertTaskAction(taskId: string, reason: string, submissionId?: string) {
  try {
    const actor = await getActor();
    const input = z.object({ taskId: z.string().min(1), reason: z.string().trim().min(1), submissionId: z.string().min(1).optional() }).parse({ taskId, reason, submissionId });
    await revertTask(actor, input.taskId, input.reason, input.submissionId);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Đánh dấu hoàn thành/chưa hoàn thành đầu mục checklist con */
export async function toggleChecklistItemAction(itemId: string, done: boolean) {
  try {
    const actor = await getActor();
    await toggleChecklistItem(actor, itemId, done);
    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/** Cập nhật trạng thái công việc kéo-thả hoặc từ Kanban board */
export async function updateKanbanTaskStatusAction(taskId: string, status: string, note?: string) {
  try {
    const actor = await getActor();
    await updateKanbanTaskStatus(actor, taskId, status, note);
    revalidateTaskLifecycleViews();
    return { success: true };
  } catch (error) {
    console.error("Error in updateKanbanTaskStatusAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/** Server Action lấy thông tin chi tiết đầy đủ của công việc cho Drawer */
export async function getTaskDetailFullAction(taskId: string) {
  try {
    const actor = await getActor();
    const [detail, dossier] = await Promise.all([
      getTaskDetailFull(actor, taskId),
      getTaskHandover(actor, taskId),
    ]);
    return { success: true, data: { ...detail, dossier } };
  } catch (error) {
    console.error("Error in getTaskDetailFullAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/** Server Action đăng bình luận / trao đổi nội bộ */
export async function addTaskCommentAction(taskId: string, body: string) {
  try {
    const actor = await getActor();
    const comment = await addTaskComment(actor, taskId, body);
    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true, data: comment };
  } catch (error) {
    console.error("Error in addTaskCommentAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/** Server Action thêm mới một mục checklist */
export async function addChecklistItemAction(taskId: string, title: string) {
  try {
    const actor = await getActor();
    const trimmed = (title ?? "").trim();
    if (!trimmed) return { success: false, error: "Tên mục không được để trống" };

    const task = await prisma.task.findFirst({
      where: { id: taskId, deletedAt: null },
      select: {
        id: true,
        managerId: true,
        assigneeId: true,
        executorId: true,
        customer: { select: { managerId: true, assigneeId: true, executorId: true } },
        parentTask: {
          select: {
            managerId: true,
            assigneeId: true,
            executorId: true,
            customer: { select: { managerId: true, assigneeId: true } },
          },
        },
      },
    });

    if (!task) return { success: false, error: "Không tìm thấy công việc" };

    const subordinates = actor.role === "CEO" ? [] : await getSubordinateUserIds(actor.userId);
    assertTaskAccess(actor, task, "write", subordinates);

    const count = await prisma.taskChecklistItem.count({ where: { taskId } });
    const item = await prisma.taskChecklistItem.create({
      data: { taskId, title: trimmed, order: count, isRequired: true },
    });

    await audit({
      userId: actor.userId,
      action: "ops.addChecklistItem",
      entityType: "TaskChecklistItem",
      entityId: item.id,
      detail: `Thêm mục checklist thủ công: "${trimmed}"`,
    });

    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true, data: item };
  } catch (error) {
    console.error("Error in addChecklistItemAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/** Server Action xóa một mục checklist */
export async function deleteChecklistItemAction(itemId: string) {
  try {
    const actor = await getActor();
    await deleteChecklistItem(actor, itemId);
    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true };
  } catch (error) {
    console.error("Error in deleteChecklistItemAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

const updateTaskDetailSchema = z.object({
  title: z.string().min(1, "Tiêu đề không được để trống").optional(),
  period: z.string().regex(/^\d{4}-\d{2}$/, "Kỳ không hợp lệ (YYYY-MM)").optional().nullable(),
  dueAt: z.string().optional().nullable(),
  customerId: z.string().optional().nullable(),
  managerId: z.string().optional().nullable(),
  assigneeId: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
});

/** Server Action cập nhật chi tiết các thuộc tính công việc từ Drawer Form */
export async function updateTaskDetailAction(
  taskId: string,
  data: {
    title?: string;
    period?: string;
    dueAt?: string | null;
    customerId?: string | null;
    managerId?: string | null;
    assigneeId?: string | null;
    note?: string | null;
  }
) {
  try {
    const actor = await getActor();
    
    // Validate input data using Zod
    const parsed = updateTaskDetailSchema.safeParse(data);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues.map((e) => e.message).join(", ") };
    }

    await updateTaskDetail(actor, taskId, parsed.data as Parameters<typeof updateTaskDetail>[2]);

    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true, message: "Đã cập nhật công việc" };
  } catch (error) {
    console.error("Error in updateTaskDetailAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/** Server Action xóa mềm công việc */
export async function deleteTaskAction(taskId: string) {
  try {
    const actor = await getActor();
    if (actor.role !== Role.CEO && actor.role !== Role.MANAGER) {
      return { success: false, error: "Bạn không có quyền xoá công việc" };
    }

    const parentIds = await prisma.$transaction(
      (tx) => softDeleteTasks(tx, [taskId], actor.userId, "task.delete"),
      { isolationLevel: "Serializable" },
    );
    for (const parentId of parentIds) await recomputeParentStatus(parentId);

    revalidatePath("/work");
    revalidatePath("/tasks");
    return { success: true, message: "Đã xoá công việc" };
  } catch (error) {
    console.error("Error in deleteTaskAction:", error);
    return { success: false, error: toUserMessage(error) };
  }
}

/** Helper Server Action lấy danh sách nhân viên và khách hàng phục vụ dropdown Drawer */
export async function getStaffAndCustomersListAction() {
  try {
    const [staff, customers] = await Promise.all([
      prisma.user.findMany({
        where: { deletedAt: null, active: true },
        select: { id: true, name: true, role: true, departmentId: true },
        orderBy: { name: "asc" },
      }),
      prisma.customer.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true, taxCode: true, fileCode: true },
        orderBy: { name: "asc" },
      }),
    ]);

    return { success: true, data: { staff, customers } };
  } catch (error) {
    console.error("Error in getStaffAndCustomersListAction:", error);
    return { success: false, error: toUserMessage(error), data: { staff: [], customers: [] } };
  }
}

