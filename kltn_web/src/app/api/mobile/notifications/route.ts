import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { NotificationService } from "@/modules/notifications/service";
import { mobileNotificationDtos, withMobileNotifications } from "@/modules/notifications/mobile-notifications";

export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileNotifications(request, async userId => {
    const query = new URL(request.url).searchParams;
    const { notifications, ...data } = await NotificationService.getUserNotificationPage(userId, {
      page: query.get("page") ?? undefined, limit: query.get("limit") ?? undefined,
      filter: query.get("filter") ?? undefined, cursor: query.get("cursor") ?? undefined,
      category: query.get("category") ?? undefined,
    });
    return mobileSuccess({ ...data, items: await mobileNotificationDtos(userId, notifications) }, "Lấy danh sách thông báo thành công");
  });
}
