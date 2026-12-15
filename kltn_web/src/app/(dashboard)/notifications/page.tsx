import { requireActor } from "@/lib/actor";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";

export default async function NotificationsPage() {
  const actor = await requireActor();
  return <NotificationCenter key={actor.userId} account={actor.userId} />;
}
