import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileNotifications } from "@/modules/notifications/mobile-notifications";
import { getNotificationPreferences, updateNotificationPreferences } from "@/modules/notifications/preferences";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileNotifications(request, async userId => mobileSuccess(await getNotificationPreferences(userId)));
}
export async function PATCH(request: Request) {
  return withMobileNotifications(request, async userId => mobileSuccess(await updateNotificationPreferences(userId, await request.json().catch(() => null)), "Đã lưu tùy chọn thông báo."));
}
