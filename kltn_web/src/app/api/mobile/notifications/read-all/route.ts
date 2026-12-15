import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { NotificationService } from "@/modules/notifications/service";
import { withMobileNotifications } from "@/modules/notifications/mobile-notifications";

export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request) {
  return withMobileNotifications(request, async userId => {
    const result = await NotificationService.markAllNotificationsAsRead(userId);
    return mobileSuccess({ updatedCount: result.count, unreadCount: await NotificationService.getUnreadCount(userId) }, "Đã đánh dấu tất cả là đã đọc.");
  });
}
