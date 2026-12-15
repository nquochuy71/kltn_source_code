import type { Notification } from "@prisma/client";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getMobileAuthUser, mobileError } from "@/lib/mobile-auth";
import { prisma } from "@/lib/db";
import { getUserRoles } from "@/lib/rbac";
import { getAccessibleLeaveRequestDetails } from "@/modules/hr/leave-service";

export const NotificationIdSchema = z.string().trim().min(1).max(128);

export function mobileNotificationDto(item: Notification) {
  return {
    id: item.id, title: item.title, body: item.body, link: item.link, type: item.type,
    entityType: item.entityType, entityId: item.entityId, read: item.read,
    readAt: item.readAt?.toISOString() ?? null, createdAt: item.createdAt.toISOString(),
  };
}

export async function mobileNotificationDtos(userId: string, items: Notification[]) {
  const ids = [...new Set(items.filter(item => item.entityType === "LeaveRequest" && item.entityId).map(item => item.entityId!))];
  if (!ids.length) return items.map(item => ({ ...mobileNotificationDto(item), leaveRequest: null }));
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });
  const details = await getAccessibleLeaveRequestDetails({ userId, role: user.role, roles: await getUserRoles(userId, user.role) }, ids);
  const byId = new Map(details.map(detail => [detail.request.id, detail]));
  return items.map(item => ({ ...mobileNotificationDto(item),
    leaveRequest: item.entityType === "LeaveRequest" && item.entityId ? byId.get(item.entityId) ?? null : null }));
}

export async function withMobileNotifications(request: Request, handler: (userId: string) => Promise<Response>) {
  let response: Response;
  try {
    const user = await getMobileAuthUser(request);
    response = user ? await handler(user.id) : mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
  } catch (error) {
    if (error instanceof z.ZodError) response = mobileError("INVALID_INPUT", "Tham số thông báo không hợp lệ.", 422);
    else if (error instanceof AppError) response = mobileError(error.code, error.userMessage, error.httpStatus);
    else {
      console.error("Mobile notifications error:", error instanceof Error ? error.name : "UnknownError");
      response = mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý thông báo. Vui lòng thử lại.", 500);
    }
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
