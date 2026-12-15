import "server-only";
import { randomUUID } from "node:crypto";
import { AttachmentKind } from "@prisma/client";
import type { Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { getCustomerScopeWhere, getSubordinateUserIds, hasEffectivePermission, requirePermission } from "@/lib/rbac";
import { deleteFile, saveFile } from "@/lib/storage";
import { MAX_FILE_SIZE_BYTES } from "@/lib/storage/constants";
import { getOfficeAttachmentContentType } from "@/lib/storage/office-attachments";
import { NotificationService } from "@/modules/notifications/service";
import { ADHOC_JOB, ADHOC_STEP } from "./kind";
import { createAdHocTaskSchema, taskInstructionFilesSchema } from "./validations";
import { TASK_INSTRUCTION_FOLDER, validateTaskInstructionFiles } from "./instruction-files";

export async function getAdHocCreateOptions(actor: Pick<Actor, "userId" | "role">, options?: { customerIds?: string[] }) {
  const canCreate = await hasEffectivePermission(actor.userId, "tasks.create", actor.role);
  if (!canCreate) return { canCreate, staff: [], customers: [] };
  const canAssign = await hasEffectivePermission(actor.userId, "tasks.assign", actor.role);
  const staffIds = canAssign && actor.role !== "CEO" ? await getSubordinateUserIds(actor.userId) : null;
  const [staff, customers] = await Promise.all([
    canAssign ? prisma.user.findMany({
      where: { id: { not: actor.userId, ...(staffIds ? { in: staffIds } : {}) }, active: true, deletedAt: null },
      select: { id: true, name: true }, orderBy: { name: "asc" },
    }) : [],
    options?.customerIds?.length === 0 ? [] : prisma.customer.findMany({
      where: { AND: [await getCustomerScopeWhere(actor), ...(options?.customerIds ? [{ id: { in: options.customerIds } }] : [])] },
      select: { id: true, name: true, fileCode: true }, orderBy: { name: "asc" },
    }),
  ]);
  return { canCreate, staff, customers };
}

type MeetingTaskSource = { meetingInviteId: string; meetingActionKey: string };

export async function createAdHocTask(actor: Actor, input: unknown, meetingSource?: MeetingTaskSource, files: unknown = []) {
  await requirePermission(actor.userId, actor.role, "tasks.create");
  const parsed = createAdHocTaskSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ");
  }
  const attachments = taskInstructionFilesSchema.safeParse(files);
  if (!attachments.success) throw new ValidationError("Tệp hướng dẫn không hợp lệ.");
  const fileError = validateTaskInstructionFiles(attachments.data);
  if (fileError) throw new ValidationError(fileError);

  const {
    title,
    customerId,
    dueAt,
    isSelfAssigned,
    assigneeIds,
    note,
    checklistRaw,
    subtasksRaw,
    steps,
  } = parsed.data;

  let dueDateTime: Date | null = null;
  if (dueAt) {
    const date = typeof dueAt === "string" ? dueAt : dueAt.toISOString().slice(0, 10);
    const day = new Date(`${date}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
      throw new ValidationError("Ngày đến hạn không hợp lệ.");
    }
    dueDateTime = new Date(`${date}T23:59:59.999+07:00`);
  }

  const checklistLines: string[] = (checklistRaw || "")
    .split("\n")
    .map((l: string) => l.trim())
    .filter((l: string) => Boolean(l));

  const subtaskLines = steps ?? subtasksRaw.split("\n").map((title) => title.trim()).filter(Boolean)
    .map((title) => ({ title, requiresReview: false, isGate: false }));
  if (subtaskLines.length > 40) throw new ValidationError("Chỉ hỗ trợ tối đa 40 bước.");
  const targetAssigneeIds = isSelfAssigned ? [actor.userId] : [...new Set(assigneeIds)];
  if (!targetAssigneeIds.length) throw new ValidationError("Vui lòng chọn ít nhất một người nhận việc.");
  if (!meetingSource && !isSelfAssigned && targetAssigneeIds.includes(actor.userId)) throw new ValidationError("Dùng chế độ tự giao để tạo việc cho bản thân.");
  const managerId = actor.userId;
  if (targetAssigneeIds.includes(actor.userId) && subtaskLines.some((step) => step.requiresReview)) {
    throw new ValidationError("Bước cần QC phải có người duyệt độc lập.");
  }
  if (targetAssigneeIds.some((id) => id !== actor.userId)) {
    await requirePermission(actor.userId, actor.role, "tasks.assign");
    const scope = actor.role === "CEO" ? null : new Set([actor.userId, ...await getSubordinateUserIds(actor.userId)]);
    if (scope && targetAssigneeIds.some((id) => !scope.has(id))) throw new ForbiddenError("Người nhận nằm ngoài phạm vi phân công.");
  }
  if (customerId && !await prisma.customer.findFirst({ where: { AND: [
    { id: customerId, deletedAt: null }, await getCustomerScopeWhere({ userId: actor.userId, role: actor.role }),
  ] }, select: { id: true } })) throw new ForbiddenError("Khách hàng nằm ngoài phạm vi được phép.");
  if (await prisma.user.count({ where: { id: { in: targetAssigneeIds }, active: true, deletedAt: null } }) !== targetAssigneeIds.length) {
    throw new ValidationError("Có người nhận không còn hoạt động.");
  }

  // Xác định kỳ hiện tại (YYYY-MM) dựa trên hạn hoặc ngày hiện tại
  const taskPeriod = (dueDateTime ?? new Date(Date.now() + 7 * 60 * 60 * 1000)).toISOString().slice(0, 7);
  const adHocAssignmentBatchId = targetAssigneeIds.length > 1 ? randomUUID() : undefined;

  const storedFiles: { storageKey: string; originalName: string; contentType: string; size: number }[] = [];
  const discardStoredFiles = () => Promise.allSettled(storedFiles.map(file => deleteFile(file.storageKey)));
  try {
    for (const file of attachments.data) {
      const contentType = getOfficeAttachmentContentType(file.name, file.type);
      const { storageKey, size } = await saveFile(Buffer.from(await file.arrayBuffer()), file.name, {
        folder: TASK_INSTRUCTION_FOLDER,
        contentType,
        maxBytes: MAX_FILE_SIZE_BYTES,
      });
      storedFiles.push({ storageKey, size, contentType, originalName: file.name.slice(0, 255).toWellFormed() });
    }
  } catch (error) {
    await discardStoredFiles();
    throw error;
  }

  const createdTaskIds = await prisma.$transaction(async (tx) => {
    const createdTaskIds: string[] = [];
    for (const targetAssigneeId of targetAssigneeIds) {
      // 1. Tạo Task chính
      const parentTask = await tx.task.create({
        data: {
          title,
          type: ADHOC_JOB,
          taskKind: null,
          status: "TODO",
          period: taskPeriod,
          customerId: customerId || null,
          managerId,
          assigneeId: targetAssigneeId,
          executorId: targetAssigneeId,
          dueAt: dueDateTime,
          note: note || null,
          adHocAssignmentBatchId,
          meetingInviteId: meetingSource?.meetingInviteId,
          // Keep one source key per assignment batch so retries cannot duplicate it.
          meetingActionKey: createdTaskIds.length === 0 ? meetingSource?.meetingActionKey : undefined,
        },
      });

      createdTaskIds.push(parentTask.id);

      if (storedFiles.length) {
        await tx.attachment.createMany({
          data: storedFiles.map(file => ({
            ...file,
            taskId: parentTask.id,
            kind: AttachmentKind.DOCUMENT,
            uploadedById: actor.userId,
            manualUpload: true,
          })),
        });
      }

      // 2. Tạo checklist items (nếu có)
      if (checklistLines.length > 0) {
        await tx.taskChecklistItem.createMany({
          data: checklistLines.map((itemTitle: string, idx: number) => ({
            taskId: parentTask.id,
            title: itemTitle,
            isRequired: true,
            done: false,
            order: idx,
            customerId: customerId || null,
          })),
        });
      }

      // 3. Tạo các đầu việc con tương tác (nếu có)
      if (subtaskLines.length > 0) {
        for (let i = 0; i < subtaskLines.length; i++) {
          await tx.task.create({
            data: {
              title: subtaskLines[i].title,
              isGate: subtaskLines[i].isGate,
              requiresReview: subtaskLines[i].requiresReview,
              type: ADHOC_STEP,
              taskKind: null,
              status: "TODO",
              period: taskPeriod,
              parentTaskId: parentTask.id,
              customerId: customerId || null,
              managerId,
              assigneeId: targetAssigneeId,
              executorId: targetAssigneeId,
              phase: i + 1,
              dueAt: dueDateTime,
            },
          });
        }
      }
    }
    for (const [index, taskId] of createdTaskIds.entries()) {
      await audit({
        action: "tasks.adhoc.create", userId: actor.userId, entityType: "Task", entityId: taskId,
        detail: { meta: { title, period: taskPeriod, customerId: customerId || null,
          assigneeIds: [targetAssigneeIds[index]], subtasksCount: subtaskLines.length,
          instructionFilesCount: storedFiles.length, ...meetingSource } },
        activity: { note: subtaskLines.length ? `Đã tạo ${subtaskLines.length} bước thực hiện.` : null, deliverableIds: [] },
      }, tx);
    }
    return createdTaskIds;
  }).catch(async (error: unknown) => {
    await discardStoredFiles();
    if (!meetingSource || typeof error !== "object" || !error || !("code" in error) || error.code !== "P2002") throw error;
    // Another request may have created this action item while this transaction was running.
    const existing = await prisma.task.findUnique({
      where: { meetingInviteId_meetingActionKey: meetingSource }, select: { id: true, period: true },
    });
    if (!existing) throw error;
    return { existingTaskId: existing.id, period: existing.period };
  });

  if (!Array.isArray(createdTaskIds)) return { createdCount: 0, ids: [createdTaskIds.existingTaskId], period: createdTaskIds.period };

  // Gửi thông báo sau khi commit.
  if (!isSelfAssigned) {
    const sender = await prisma.user.findUnique({
      where: { id: actor.userId },
      select: { name: true },
    });
    const senderName = sender?.name || "Quản lý";

    const formattedDate = dueDateTime
      ? `${String(dueDateTime.getDate()).padStart(2, "0")}/${String(dueDateTime.getMonth() + 1).padStart(2, "0")}/${dueDateTime.getFullYear()}`
      : null;

    for (const [index, recipientId] of targetAssigneeIds.entries()) {
      if (recipientId === actor.userId) continue;
      await NotificationService.emit({
        recipientIds: [recipientId],
        title: `${senderName} giao: ${title}${formattedDate ? ` · Hạn ${formattedDate}` : ""}`,
        body: `${senderName} đã giao cho bạn công việc: "${title}"${formattedDate ? ` (Hạn chót: ${formattedDate})` : ""}.`,
        link: `/tasks/${createdTaskIds[index]}`,
        type: "TASK_ASSIGNED",
        excludeActorId: actor.userId,
      });

    }
  }
  return { createdCount: createdTaskIds.length, ids: createdTaskIds, period: taskPeriod };
}
