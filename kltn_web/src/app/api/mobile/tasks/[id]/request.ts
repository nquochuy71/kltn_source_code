import { z } from "zod";
import { getMobileAuthUser, mobileError } from "@/lib/mobile-auth";
import { AppError } from "@/lib/errors";
import { getUserRoles, requirePermission } from "@/lib/rbac";
import { assertMobileTaskPermission } from "@/modules/ops/mobile-task-access";
import type { Actor } from "@/lib/actor";

export const taskId = z.string().min(1).max(191);
export const documentIds = z.array(taskId).min(1).max(100);
export async function withTask(request: Request, id: string, mode: "read" | "work" | "review" | "assign",
  handle: (actor: Actor, id: string) => Promise<Response>) {
  try {
    const user = await getMobileAuthUser(request);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập.", 401);
    if (mode === "review" || mode === "assign") await requirePermission(user.id, user.role, `tasks.${mode}`);
    else await assertMobileTaskPermission(user, mode);
    const response = await handle({ userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) }, taskId.parse(id));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return mobileError("INVALID_INPUT", "Dữ liệu không hợp lệ.", 400);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý công việc.", 500);
  }
}
