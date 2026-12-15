import { z } from "zod";
import { prisma } from "@/lib/db";
import { mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { loadFile } from "@/lib/storage";
import { getTaskDetailFull } from "@/modules/ops/service";
import { addTaskDeliverableLink, removeTaskDeliverable, TASK_DELIVERABLE_MAX_BYTES, uploadTaskDeliverableFile } from "@/modules/tasks/deliverables-service";
import { getTaskHandover, handoverTaskToCustomer } from "@/modules/tasks/handover-service";
import { documentIds, taskId, withTask } from "../request";

export const OPTIONS = mobileOptions;
type Context = { params: Promise<{ id: string }> };
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link"), url: z.string().max(2000), title: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("handover"), ids: documentIds, recipient: z.string().max(250).optional(), note: z.string().max(5000).optional() }),
]);
export async function GET(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "read", async (actor, id) => {
    const attachmentId = new URL(request.url).searchParams.get("attachmentId");
    if (!attachmentId) {
      const dossier = await getTaskHandover(actor, id);
      return dossier.success ? mobileSuccess({ ...dossier.data, maxBytes: TASK_DELIVERABLE_MAX_BYTES })
        : mobileError("FORBIDDEN", dossier.error, 403);
    }
    const detail = await getTaskDetailFull(actor, id);
    const source = detail.activity.find(event => event.files.some(file => file.attachmentId === attachmentId));
    const file = await prisma.attachment.findFirst({
      where: { id: taskId.parse(attachmentId), deletedAt: null, OR: [
        { taskId: id, taskDeliverable: { taskId: id, deletedAt: null } },
        ...(source ? [{ taskId: source.taskId }] : []),
      ] },
      select: { storageKey: true, size: true, originalName: true, contentType: true },
    });
    if (!file?.storageKey) return mobileError("NOT_FOUND", "Không tìm thấy tài liệu.", 404);
    if ((file.size ?? 0) > TASK_DELIVERABLE_MAX_BYTES) return mobileError("INVALID_INPUT", "Tệp vượt giới hạn tải.", 413);
    const bytes = await loadFile(file.storageKey, { signal: request.signal });
    if (bytes.length > TASK_DELIVERABLE_MAX_BYTES) return mobileError("INVALID_INPUT", "Tệp vượt giới hạn tải.", 413);
    const headers = new Headers(mobileOptions().headers);
    headers.set("Content-Type", file.contentType ?? "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName.toWellFormed()).replace(/'/g, "%27")}`);
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(new Uint8Array(bytes), { headers });
  });
}
export async function POST(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "work", async (actor, id) => {
    const detail = await getTaskDetailFull(actor, id);
    const lockedForEditing = detail.isLocked && !!detail.parentTaskId;
    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      if (lockedForEditing) return mobileError("FORBIDDEN", "Công việc đang bị khóa.", 403);
      if (Number(request.headers.get("content-length")) > TASK_DELIVERABLE_MAX_BYTES + 65536) return mobileError("INVALID_INPUT", "Tệp vượt giới hạn.", 413);
      const file = (await request.formData()).get("file");
      if (!(file instanceof File)) return mobileError("INVALID_INPUT", "Chọn tệp cần gửi.", 400);
      if (file.size > TASK_DELIVERABLE_MAX_BYTES) return mobileError("INVALID_INPUT", "Tệp vượt giới hạn.", 413);
      const result = await uploadTaskDeliverableFile(actor, id, file);
      return result.success ? mobileSuccess(result.data, "Đã lưu tệp.", 201) : mobileError("INVALID_INPUT", result.error ?? "Không lưu được tệp.", 400);
    }
    const input = inputSchema.parse(await request.json());
    if (input.action === "handover") {
      const result = await handoverTaskToCustomer(actor, { ...input, taskId: id });
      return result.success ? mobileSuccess({ id }, "Đã ghi nhận bàn giao.") : mobileError("INVALID_INPUT", result.error ?? "Không ghi nhận được bàn giao.", 400);
    }
    if (lockedForEditing) return mobileError("FORBIDDEN", "Công việc đang bị khóa.", 403);
    const result = await addTaskDeliverableLink(actor, id, input.url, input.title);
    return result.success ? mobileSuccess(result.data, "Đã lưu liên kết.", 201) : mobileError("INVALID_INPUT", result.error ?? "Không lưu được liên kết.", 400);
  });
}
export async function DELETE(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "work", async (actor, id) => {
    const detail = await getTaskDetailFull(actor, id);
    if (detail.isLocked && detail.parentTaskId) return mobileError("FORBIDDEN", "Công việc đang bị khóa.", 403);
    const deliverableId = taskId.parse(new URL(request.url).searchParams.get("deliverableId"));
    const result = await removeTaskDeliverable(actor, deliverableId, id);
    return result.success ? mobileSuccess({ id: deliverableId }) : mobileError("INVALID_INPUT", result.error ?? "Không xóa được tài liệu.", 400);
  });
}
