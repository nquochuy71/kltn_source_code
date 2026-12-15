import { NextRequest } from "next/server";
import { z } from "zod";
import { getMobileAuthUser, mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getUserRoles, hasEffectivePermission } from "@/lib/rbac";
import { AppError } from "@/lib/errors";
import { escalateStuck, resolveStuck } from "@/modules/ops/service";

const ActionSchema = z.object({
  taskId: z.string().min(1),
  action: z.enum(["approve", "revert", "resolve", "escalate"]),
  note: z.string().trim().max(2000).optional(),
}).strict().superRefine((value, ctx) => {
  if (["revert", "resolve"].includes(value.action) && !value.note) {
    ctx.addIssue({ code: "custom", path: ["note"], message: "Vui lòng nhập lý do hoặc hướng xử lý" });
  }
});

export async function OPTIONS() { return mobileOptions(); }

export async function POST(req: NextRequest) {
  try {
    const user = await getMobileAuthUser(req);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    const parsed = ActionSchema.safeParse(await req.json());
    if (!parsed.success) return mobileError("INVALID_INPUT", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const { taskId, action, note } = parsed.data;
    const permission = action === "approve" || action === "revert" ? "tasks.review" : "tasks.stuck";
    if (!(await hasEffectivePermission(user.id, permission, user.role))) {
      return mobileError("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này", 403);
    }
    const actor = { userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) };
    if (action === "approve" || action === "revert") return mobileError("CONFLICT", "Mở hồ sơ nộp QC trước khi xử lý.", 409);
    if (action === "resolve") await resolveStuck(actor, taskId, note!);
    if (action === "escalate") await escalateStuck(actor, taskId);
    return mobileSuccess({ taskId, action }, "Đã cập nhật công việc");
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    if (error instanceof SyntaxError) return mobileError("INVALID_INPUT", "Dữ liệu không hợp lệ", 400);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể cập nhật công việc. Vui lòng thử lại.", 500);
  }
}
