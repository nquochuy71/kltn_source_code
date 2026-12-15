import { z } from "zod";
import type { Actor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { getMobileAuthUser, mobileError } from "@/lib/mobile-auth";
import { getUserRoles } from "@/lib/rbac";

export const LeaveListQuery = z.object({
  status: z.enum(["ALL", "PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "CANCEL_REQUESTED", "CANCELLED"]).default("ALL"),
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().max(100).default(""),
  departmentId: z.string().max(191).optional(),
});

export function leavePagination(query: z.infer<typeof LeaveListQuery>, counts: { total: number; pending: number; approved: number; rejected: number; withdrawn: number; cancel_requested: number; cancelled: number }) {
  const totalItems = query.status === "ALL" ? counts.total : counts[query.status.toLowerCase() as Exclude<keyof typeof counts, "total">];
  return { page: query.page, limit: query.limit, totalItems, hasMore: query.page * query.limit < totalItems };
}

export async function withMobileLeave(request: Request, handler: (actor: Actor) => Promise<Response>) {
  let response: Response;
  try {
    const user = await getMobileAuthUser(request);
    if (!user) response = mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục.", 401);
    else response = await handler({ userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) });
  } catch (error) {
    response = error instanceof AppError ? mobileError(error.code, error.userMessage, error.httpStatus) :
      error instanceof z.ZodError ? mobileError("INVALID_INPUT", error.issues[0]?.message || "Dữ liệu không hợp lệ.", 422) :
        error instanceof SyntaxError ? mobileError("INVALID_INPUT", "Nội dung JSON không hợp lệ.", 400) :
          mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý đơn nghỉ phép. Vui lòng thử lại.", 500);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
