import { prisma } from "@/lib/db";
import { loadFile } from "@/lib/storage";
import { TASK_DELIVERABLE_MAX_BYTES } from "@/modules/tasks/deliverables-service";
import { z } from "zod";
import { getMobileAuthUser, mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { AppError, ValidationError } from "@/lib/errors";
import { getUserRoles } from "@/lib/rbac";
import { assertMobileTaskPermission } from "@/modules/ops/mobile-task-access";
import { docsReceived, getTaskDetailFull, pauseTask, resumeTask, submitTaskForReview, waitForDocs } from "@/modules/ops/service";

const ActionSchema = z.object({
  action: z.enum(["pause", "resume", "wait_for_docs", "docs_received", "submit_qc", "download_evidence"]),
  attachmentId: z.string().min(1).max(191).optional(),
  deliverableIds: z.array(z.string().min(1).max(191)).min(1).max(100).optional(),
  note: z.string().trim().max(2000).optional(),
  evidenceUrl: z.string().trim().max(2000).url().refine(url => /^https?:\/\//i.test(url)).optional(),
}).strict();

export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getMobileAuthUser(request);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);

    const id = z.string().min(1).max(191).parse((await params).id);
    const input = ActionSchema.parse(await request.json());
    const actor = { userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) };
    await assertMobileTaskPermission(user, input.action === "download_evidence" ? "read" : undefined);
    if (input.action === "download_evidence") {
      const detail = await getTaskDetailFull(actor, id);
      if (!input.attachmentId || !detail.activity.some((event) => event.files.some((file) => file.attachmentId === input.attachmentId))) {
        return mobileError("NOT_FOUND", "Không tìm thấy tệp đối chứng.", 404);
      }
      const attachment = await prisma.attachment.findFirst({ where: { id: input.attachmentId, deletedAt: null } });
      if (!attachment?.storageKey) return mobileError("NOT_FOUND", "Không tìm thấy tệp đối chứng.", 404);
      if ((attachment.size ?? 0) > TASK_DELIVERABLE_MAX_BYTES) throw new ValidationError("Tệp vượt quá giới hạn tải xuống.");
      const buffer = await loadFile(attachment.storageKey, { signal: request.signal });
      if (buffer.length > TASK_DELIVERABLE_MAX_BYTES) throw new ValidationError("Tệp vượt quá giới hạn tải xuống.");
      return mobileSuccess({ name: attachment.originalName, contentType: attachment.contentType ?? "application/octet-stream", base64: buffer.toString("base64") });
    }
    const task = await getTaskDetailFull(actor, id);
    if (task.steps.length || ["CATEGORY_JOB", "MONTHLY_JOB"].includes(task.type ?? "")) throw new ValidationError("Hãy thao tác trên từng bước của kỳ.");
    if (task.isLocked) throw new ValidationError("Công việc đang bị khóa.");
    if (input.action === "pause") await pauseTask(actor, id);
    if (input.action === "resume") await resumeTask(actor, id);
    if (input.action === "wait_for_docs") await waitForDocs(actor, id, input.note);
    if (input.action === "docs_received") await docsReceived(actor, id);
    if (input.action === "submit_qc") {
      if (task.type !== "ADHOC_STEP" && task.status !== "DONE") throw new ValidationError("Hãy hoàn tất phần làm trước khi nộp QC.");
      await submitTaskForReview(actor, id, input.deliverableIds, input.note,
        input.evidenceUrl ? { url: input.evidenceUrl, title: "Sản phẩm nộp QC" } : undefined);
    }
    return mobileSuccess({ id }, "Đã cập nhật công việc");
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return mobileError("INVALID_INPUT", "Thao tác công việc không hợp lệ", 400);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể cập nhật công việc. Vui lòng thử lại.", 500);
  }
}
