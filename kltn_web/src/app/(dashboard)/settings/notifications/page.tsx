import { requireActor } from "@/lib/actor";
import { getNotificationPreferences } from "@/modules/notifications/preferences";
import { NotificationPreferences } from "@/components/notifications/NotificationPreferences";
import { DesktopNotificationPermission } from "@/components/notifications/DesktopNotificationPermission";
export default async function NotificationSettingsPage() {
  const actor = await requireActor();
  return <><div className="mx-auto max-w-4xl px-3 pt-4"><DesktopNotificationPermission /></div><NotificationPreferences initial={await getNotificationPreferences(actor.userId)} /></>;
}
