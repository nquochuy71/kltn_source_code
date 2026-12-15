import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import type { Actor } from "@/lib/actor";
import { toUserMessage } from "@/lib/errors";
import { saveFile, deleteFile } from "@/lib/storage";
import { assertTaskAccess } from "@/modules/ops/service";
import { revalidatePath } from "next/cache";
import { AttachmentKind } from "@prisma/client";

export const TASK_DELIVERABLE_MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED: Record<string, string[]> = {
  pdf: ["application/pdf"],
  xml: ["application/xml", "text/xml", "application/octet-stream"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  xls: ["application/vnd.ms-excel", "application/octet-stream"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  doc: ["application/msword", "application/octet-stream"],
  zip: ["application/zip", "application/x-zip-compressed", "application/octet-stream"],
  rar: ["application/vnd.rar", "application/x-rar-compressed", "application/octet-stream"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
};

const httpUrl = z.string().trim().url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "http:" || protocol === "https:";
}, "URL chỉ được dùng giao thức http hoặc https");

async function taskForWrite(taskId: string, actor: Actor) {
  if (!actor) throw new Error("Chưa đăng nhập");
  const task = await prisma.task.findFirst({
    where: { id: taskId, deletedAt: null },
    select: {
      id: true, customerId: true, managerId: true, assigneeId: true, executorId: true, parentTask: { select: { managerId: true, assigneeId: true, executorId: true } },
    },
  });
  if (!task) throw new Error("Không tìm thấy công việc");
  assertTaskAccess(actor, task, "write", []);
  return task;
}

function extensionOf(name: string) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

export async function uploadTaskDeliverableFile(actor: Actor, taskId: string, file: File, title?: string, note?: string) {
  let storageKey: string | undefined;
  try {
    await taskForWrite(taskId, actor);
    if (!file || file.size === 0) throw new Error("Vui lòng chọn file");
    if (file.size > TASK_DELIVERABLE_MAX_BYTES) throw new Error("File deliverable không được vượt quá 25 MB");
    const ext = extensionOf(file.name);
    const allowedMimes = ALLOWED[ext];
    if (!allowedMimes || !allowedMimes.includes(file.type || "application/octet-stream")) {
      throw new Error("Định dạng file không được hỗ trợ hoặc MIME không khớp");
    }
    const saved = await saveFile(Buffer.from(await file.arrayBuffer()), file.name, {
      contentType: file.type,
      folder: "task-deliverables",
      maxBytes: TASK_DELIVERABLE_MAX_BYTES,
    });
    storageKey = saved.storageKey;
    const deliverable = await prisma.$transaction(async (tx) => {
      const attachment = await tx.attachment.create({ data: {
        taskId, kind: AttachmentKind.TASK_DELIVERABLE, uploadedById: actor.userId,
        originalName: file.name.slice(0, 255), storageKey: saved.storageKey,
        contentType: file.type || null, size: saved.size, manualUpload: true,
      } });
      return tx.taskDeliverable.create({
        data: { taskId, type: "FILE", title: (title?.trim() || file.name).slice(0, 200), note: note?.trim() || null, createdById: actor.userId, attachmentId: attachment.id },
        select: { id: true },
      });
    });
    storageKey = undefined;
    await audit({ userId: actor.userId, action: "tasks.uploadDeliverable", entityType: "TaskDeliverable", entityId: deliverable.id, detail: file.name });
    await audit({ userId: actor.userId, action: "task.upload_deliverable", entityType: "Task", entityId: taskId, detail: file.name, activity: { deliverableIds: [deliverable.id] } });
    revalidatePath(`/tasks/${taskId}`);
    revalidatePath("/work");
    return { success: true, data: deliverable };
  } catch (error) {
    if (storageKey) await deleteFile(storageKey).catch(() => undefined);
    return { success: false, error: toUserMessage(error) };
  }
}

export async function addTaskDeliverableLink(actor: Actor, taskId: string, url: string, title: string, note?: string) {
  try {
    await taskForWrite(taskId, actor);
    const safeUrl = httpUrl.parse(url);
    const cleanTitle = z.string().trim().min(1).max(200).parse(title);
    const deliverable = await prisma.taskDeliverable.create({
      data: { taskId, type: "LINK", title: cleanTitle, url: safeUrl, note: note?.trim() || null, createdById: actor.userId },
      select: { id: true },
    });
    await audit({ userId: actor.userId, action: "tasks.addDeliverableLink", entityType: "TaskDeliverable", entityId: deliverable.id, detail: safeUrl.slice(0, 200) });
    revalidatePath(`/tasks/${taskId}`);
    return { success: true, data: deliverable };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

export async function removeTaskDeliverable(actor: Actor, deliverableId: string, expectedTaskId?: string) {
  try {
    const item = await prisma.taskDeliverable.findFirst({ where: { id: deliverableId, deletedAt: null } });
    if (!item || (expectedTaskId && item.taskId !== expectedTaskId)) throw new Error("Không tìm thấy deliverable");
    await taskForWrite(item.taskId, actor);
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${item.taskId} FOR UPDATE`;
      const current = await tx.taskDeliverable.findFirst({ where: { id: deliverableId, deletedAt: null } });
      if (!current) throw new Error("Không tìm thấy tài liệu");
      if (current.isLocked) throw new Error("Tài liệu đã được khóa theo hồ sơ QC hoặc bàn giao");
      await tx.taskDeliverable.update({ where: { id: deliverableId }, data: { deletedAt: new Date() } });
      if (current.attachmentId) await tx.attachment.updateMany({ where: { id: current.attachmentId }, data: { deletedAt: new Date() } });
    });
    await audit({ userId: actor.userId, action: "tasks.removeDeliverable", entityType: "TaskDeliverable", entityId: deliverableId });
    revalidatePath(`/tasks/${item.taskId}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

export async function toggleDeliverableFinal(actor: Actor, deliverableId: string) {
  try {
    const item = await prisma.taskDeliverable.findFirst({ where: { id: deliverableId, deletedAt: null } });
    if (!item) throw new Error("Không tìm thấy deliverable");
    await taskForWrite(item.taskId, actor);
    if (item.isLocked) throw new Error("Deliverable đã được khóa theo luồng kiểm duyệt");
    await prisma.taskDeliverable.update({ where: { id: deliverableId }, data: { isFinal: !item.isFinal } });
    await audit({ userId: actor.userId, action: "tasks.toggleDeliverableFinal", entityType: "TaskDeliverable", entityId: deliverableId, detail: String(!item.isFinal) });
    revalidatePath(`/tasks/${item.taskId}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}
