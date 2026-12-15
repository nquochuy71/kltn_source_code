import { NotificationService } from "@/modules/notifications/service";

/**
 * Hàm gửi thông báo tương thích ngược. Chuyển tiếp tới NotificationService trung tâm.
 */
export async function notify(
  userId: string,
  input: {
    title: string;
    body?: string;
    link?: string;
    dedupeKey?: string;
    icon?: string;
    type?: string;
    excludeActorId?: string;
  }
): Promise<void> {
  await NotificationService.emit({
    recipientIds: [userId],
    title: input.title,
    body: input.body,
    link: input.link,
    type: input.type,
    dedupeKey: input.dedupeKey,
    excludeActorId: input.excludeActorId,
  });
}
