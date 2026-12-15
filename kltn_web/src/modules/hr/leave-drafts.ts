import { z } from "zod";
import type { Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { deleteFile, loadFile, saveFile } from "@/lib/storage";
import { assertLeaveReviewer } from "./leave-routing";
import { leaveAttachmentSelect, requireActiveLeaveActor, requireLeaveApprover } from "./leave-service";

export const LEAVE_FILE_LIMIT = 10 * 1024 * 1024;
export const LEAVE_FILE_COUNT = 5;
export async function readLeaveUpload(request: Request) {
  const limit = LEAVE_FILE_LIMIT + 65536;
  if (Number(request.headers.get("content-length")) > limit || !request.body) throw new ValidationError("Dữ liệu tệp vượt quá giới hạn 10 MB.");
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > limit) { await reader.cancel(); throw new ValidationError("Dữ liệu tệp vượt quá giới hạn 10 MB."); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  try { return await new Response(Buffer.concat(chunks), { headers: { "content-type": request.headers.get("content-type") || "" } }).formData(); }
  catch { throw new ValidationError("Dữ liệu tệp không hợp lệ."); }
}
export const LeaveIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,191}$/);
export const LeaveDraftSchema = z.object({
  revision: z.number().int().min(0),
  leaveType: z.string().regex(/^[A-Z0-9_]{2,50}$/).nullable(),
  startDate: z.string().date().nullable(),
  endDate: z.string().date().nullable(),
  period: z.enum(["FULL_DAY", "MORNING", "AFTERNOON"]),
  reason: z.string().max(1000),
}).strict();

const draftInclude = { attachments: { select: leaveAttachmentSelect, orderBy: { createdAt: "asc" as const } } };
const draftWhere = (userId: string) => ({ userId, submittedRequestId: null });

export async function getLeaveDrafts(actorInput: Actor, page: number, limit: number, search = "") {
  const actor = await requireActiveLeaveActor(actorInput);
  const where = { ...draftWhere(actor.userId), ...(search ? { OR: [{ reason: { contains: search, mode: "insensitive" as const } }, { leaveTypeCode: { contains: search, mode: "insensitive" as const } }] } : {}) };
  const [drafts, totalItems] = await Promise.all([
    prisma.leaveDraft.findMany({ where, include: draftInclude, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit }),
    prisma.leaveDraft.count({ where }),
  ]);
  return { drafts, pagination: { page, limit, totalItems, hasMore: page * limit < totalItems } };
}

export async function getLeaveDraft(actorInput: Actor, id: string) {
  const actor = await requireActiveLeaveActor(actorInput);
  const draft = await prisma.leaveDraft.findFirst({ where: { id, userId: actor.userId }, include: draftInclude });
  if (!draft) throw new NotFoundError("Không tìm thấy bản nháp của bạn.");
  return draft;
}

export async function saveLeaveDraft(actorInput: Actor, id: string, rawInput: unknown) {
  const actor = await requireActiveLeaveActor(actorInput);
  LeaveIdSchema.parse(id);
  const input = LeaveDraftSchema.parse(rawInput);
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.userId} FOR NO KEY UPDATE`;
    const previous = await tx.leaveDraft.findUnique({ where: { id } });
    if (previous && previous.userId !== actor.userId) throw new NotFoundError("Không tìm thấy bản nháp của bạn.");
    if (previous?.submittedRequestId) throw new ConflictError("Đơn đã gửi, không thể sửa bản nháp.");
    if ((previous?.revision ?? 0) !== input.revision) throw new ConflictError("Bản nháp đã thay đổi. Vui lòng mở lại trước khi lưu.");
    const data = { leaveTypeCode: input.leaveType, startDate: input.startDate, endDate: input.endDate, period: input.period, reason: input.reason };
    const draft = previous
      ? await tx.leaveDraft.update({ where: { id }, data: { ...data, revision: { increment: 1 } }, include: draftInclude })
      : await tx.leaveDraft.create({ data: { ...data, id, userId: actor.userId }, include: draftInclude });
    await tx.auditLog.create({ data: { userId: actor.userId, action: "leave.draft.save", entityType: "LeaveDraft", entityId: id } });
    return draft;
  });
}

export async function deleteLeaveDraft(actorInput: Actor, id: string) {
  const actor = await requireActiveLeaveActor(actorInput);
  const keys = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.userId} FOR NO KEY UPDATE`;
    const draft = await tx.leaveDraft.findFirst({ where: { id, ...draftWhere(actor.userId) }, include: { attachments: { select: { storageKey: true } } } });
    if (!draft) throw new NotFoundError("Không tìm thấy bản nháp có thể xóa.");
    await tx.leaveDraft.delete({ where: { id } });
    await tx.auditLog.create({ data: { userId: actor.userId, action: "leave.draft.delete", entityType: "LeaveDraft", entityId: id } });
    return draft.attachments.map(item => item.storageKey);
  });
  await Promise.allSettled(keys.map(key => deleteFile(key)));
}

// Evidence accepts documents/images, never executable or active HTML content.
export function validateLeaveEvidence(file: { name: string; type: string; buffer: Buffer }) {
  const name = file.name.split(/[\\/]/).pop()?.replace(/[\x00-\x1f\x7f]/g, "").trim();
  if (!name || name.length > 240) throw new ValidationError("Tên tệp không hợp lệ hoặc quá dài.");
  if (!file.buffer.length || file.buffer.length > LEAVE_FILE_LIMIT) throw new ValidationError("Mỗi tệp phải có dữ liệu và không vượt quá 10 MB.");
  const extension = name.split(".").pop()?.toLowerCase();
  const signatures: Record<string, { mime: string; valid: boolean }> = {
    pdf: { mime: "application/pdf", valid: file.buffer.subarray(0, 5).toString() === "%PDF-" },
    png: { mime: "image/png", valid: file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
    jpg: { mime: "image/jpeg", valid: file.buffer[0] === 255 && file.buffer[1] === 216 && file.buffer[2] === 255 },
    jpeg: { mime: "image/jpeg", valid: file.buffer[0] === 255 && file.buffer[1] === 216 && file.buffer[2] === 255 },
    docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", valid: file.buffer.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4])) && file.buffer.includes(Buffer.from("word/document.xml")) },
  };
  const expected = signatures[extension || ""];
  if (!expected || !expected.valid || (file.type && file.type !== "application/octet-stream" && file.type !== expected.mime)) {
    throw new ValidationError("Chỉ hỗ trợ PDF, DOCX, PNG, JPG có nội dung đúng định dạng.");
  }
  return { name, contentType: expected.mime };
}

export async function uploadLeaveEvidence(actorInput: Actor, draftId: string, revision: number, file: { name: string; type: string; buffer: Buffer }) {
  const actor = await requireActiveLeaveActor(actorInput);
  const initial = await getLeaveDraft(actor, draftId);
  if (initial.submittedRequestId) throw new ConflictError("Đơn đã gửi, không thể thêm tài liệu.");
  const validated = validateLeaveEvidence(file);
  const stored = await saveFile(file.buffer, validated.name, { folder: "leave-evidence", contentType: validated.contentType });
  try {
    return await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.userId} FOR NO KEY UPDATE`;
      const draft = await tx.leaveDraft.findFirst({ where: { id: draftId, ...draftWhere(actor.userId) }, include: { _count: { select: { attachments: true } } } });
      if (!draft || draft.revision !== revision) throw new ConflictError("Bản nháp đã thay đổi. Vui lòng mở lại trước khi thêm tệp.");
      if (draft._count.attachments >= LEAVE_FILE_COUNT) throw new ValidationError("Mỗi đơn được đính kèm tối đa 5 tệp.");
      await tx.leaveAttachment.create({ data: { draftId, storageKey: stored.storageKey, originalName: validated.name, contentType: validated.contentType, size: file.buffer.length } });
      await tx.auditLog.create({ data: { userId: actor.userId, action: "leave.attachment.upload", entityType: "LeaveDraft", entityId: draftId } });
      return tx.leaveDraft.update({ where: { id: draftId }, data: { revision: { increment: 1 } }, include: draftInclude });
    });
  } catch (error) { await Promise.allSettled([deleteFile(stored.storageKey)]); throw error; }
}

export async function removeLeaveEvidence(actorInput: Actor, id: string, revision: number) {
  const actor = await requireActiveLeaveActor(actorInput);
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.userId} FOR NO KEY UPDATE`;
    const file = await tx.leaveAttachment.findFirst({ where: { id, requestId: null, draft: draftWhere(actor.userId) }, include: { draft: true } });
    if (!file) throw new NotFoundError("Không tìm thấy tài liệu có thể xóa.");
    if (file.draft.revision !== revision) throw new ConflictError("Bản nháp đã thay đổi. Vui lòng mở lại.");
    await tx.leaveAttachment.delete({ where: { id } });
    const draft = await tx.leaveDraft.update({ where: { id: file.draftId }, data: { revision: { increment: 1 } }, include: draftInclude });
    await tx.auditLog.create({ data: { userId: actor.userId, action: "leave.attachment.delete", entityType: "LeaveDraft", entityId: file.draftId } });
    return { draft, key: file.storageKey };
  });
  await Promise.allSettled([deleteFile(result.key)]);
  return result.draft;
}

export async function downloadLeaveEvidence(actorInput: Actor, id: string, signal?: AbortSignal, includeCeoOversight = false) {
  const actor = await requireActiveLeaveActor(actorInput);
  const file = await prisma.leaveAttachment.findUnique({ where: { id }, include: { draft: { select: { userId: true } }, request: { select: { userId: true, assignedApproverId: true, approvalMode: true, firstApprovedById: true, escalatedApproverId: true } } } });
  if (!file) throw new NotFoundError("Không tìm thấy tài liệu.");
  if (file.draft.userId !== actor.userId) {
    if (!file.request) throw new ForbiddenError("Bạn không có quyền xem tài liệu này.");
    await requireLeaveApprover(actor);
    const ceoOversight = includeCeoOversight && actor.roles.includes("CEO");
    if (!ceoOversight && file.request.firstApprovedById !== actor.userId) {
      await assertLeaveReviewer(actor, file.request.userId, file.request.assignedApproverId, file.request.approvalMode, file.request.escalatedApproverId);
    }
  }
  if (file.size > LEAVE_FILE_LIMIT) throw new ValidationError("Tệp vượt quá giới hạn tải xuống.");
  const buffer = await loadFile(file.storageKey, { signal });
  if (buffer.length > LEAVE_FILE_LIMIT) throw new ValidationError("Tệp vượt quá giới hạn tải xuống.");
  return { name: file.originalName, contentType: file.contentType, buffer };
}
