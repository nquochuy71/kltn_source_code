import { NextRequest } from "next/server";
import { z } from "zod";
import { getMobileAuthUser, mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getUserRoles } from "@/lib/rbac";
import { AppError } from "@/lib/errors";
import { completeTask, getTaskDetailFull, startTask } from "@/modules/ops/service";
import { assertMobileTaskPermission } from "@/modules/ops/mobile-task-access";

const StatusSchema = z.object({ status: z.enum(["IN_PROGRESS", "DONE"]) }).strict();
export async function OPTIONS() { return mobileOptions(); }

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getMobileAuthUser(req);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    await assertMobileTaskPermission(user);
    const { id } = await params;
    if (!id) return mobileError("INVALID_INPUT", "Mã công việc không hợp lệ", 400);
    const parsed = StatusSchema.safeParse(await req.json());
    if (!parsed.success) return mobileError("INVALID_STATUS", "Trạng thái không hợp lệ", 400);
    const actor = { userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) };
    const task = await getTaskDetailFull(actor, id);
    if (task.steps.length || ["CATEGORY_JOB", "MONTHLY_JOB"].includes(task.type ?? "")) return mobileError("INVALID_STATUS", "Hãy thao tác trên từng bước của kỳ.", 400);
    if (task.isLocked) return mobileError("CONFLICT", "Công việc đang bị khóa.", 409);
    if (parsed.data.status === "IN_PROGRESS") await startTask(actor, id);
    else await completeTask(actor, id);
    return mobileSuccess({ id }, "Đã cập nhật công việc");
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    if (error instanceof SyntaxError) return mobileError("INVALID_INPUT", "Dữ liệu không hợp lệ", 400);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể cập nhật công việc. Vui lòng thử lại.", 500);
  }
}
