import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { NotFoundError } from "@/lib/errors";
import { NotificationService } from "@/modules/notifications/service";
import { mobileNotificationDtos, NotificationIdSchema, withMobileNotifications } from "@/modules/notifications/mobile-notifications";

export async function OPTIONS() { return mobileOptions(); }
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileNotifications(request, async userId => {
    const id = NotificationIdSchema.parse((await params).id);
    const item = await NotificationService.markNotificationAsRead(userId, id);
    if (!item) throw new NotFoundError("Không tìm thấy thông báo.");
    return mobileSuccess({ item: (await mobileNotificationDtos(userId, [item]))[0], unreadCount: await NotificationService.getUnreadCount(userId) }, "Đã đánh dấu đã đọc.");
  });
}
