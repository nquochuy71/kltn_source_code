import { z } from "zod";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { ConflictError, ValidationError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { fileExists } from "@/lib/storage";
import { approveGateTask, getQcReviewSnapshot, revertTask } from "@/modules/ops/service";
import { TASK_DELIVERABLE_MAX_BYTES } from "@/modules/tasks/deliverables-service";
import { taskId, withTask } from "../request";

export const OPTIONS = mobileOptions;
type Context = { params: Promise<{ id: string }> };
async function mobileSnapshot(actor: Actor, id: string) {
  const snapshot = await getQcReviewSnapshot(actor, id, true);
  const attachments = await prisma.attachment.findMany({
    where: { id: { in: snapshot.items.flatMap(item => item.attachment ? [item.attachment.id] : []) }, taskId: id, deletedAt: null },
    select: { id: true, storageKey: true },
  });
  const keys = new Map(attachments.map(file => [file.id, file.storageKey]));
  const items = await Promise.all(snapshot.items.map(async item => {
    if (!item.attachment) return item;
    const key = keys.get(item.attachment.id);
    const readable = !!key && (item.attachment.size ?? 0) <= TASK_DELIVERABLE_MAX_BYTES && await fileExists(key).catch(() => false);
    return { ...item, valid: item.valid && readable };
  }));
  return { ...snapshot, items, valid: snapshot.valid && items.every(item => item.valid) };
}
export async function GET(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "review", async (actor, id) => mobileSuccess(await mobileSnapshot(actor, id)));
}
const decision = z.object({
  action: z.enum(["approve", "revert"]), submissionId: taskId, note: z.string().trim().max(2000).optional(),
});
export async function POST(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "review", async (actor, id) => {
    const input = decision.parse(await request.json());
    if (input.action === "revert") {
      await revertTask(actor, id, input.note ?? "", input.submissionId);
    } else {
      const snapshot = await mobileSnapshot(actor, id).catch(error => {
        if (error instanceof ValidationError) throw new ConflictError("Lượt nộp đã thay đổi. Vui lòng mở lại hồ sơ.");
        throw error;
      });
      if (snapshot.submissionId !== input.submissionId) throw new ConflictError("Lượt nộp đã thay đổi. Vui lòng mở lại hồ sơ.");
      if (!snapshot.valid) throw new ValidationError("Hồ sơ thiếu tài liệu hợp lệ.");
      await approveGateTask(actor, id, input.note, input.submissionId);
    }
    return mobileSuccess({ id }, "Đã cập nhật hồ sơ QC.");
  });
}
