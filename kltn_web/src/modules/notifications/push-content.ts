/** Keep lock-screen previews short without splitting Unicode surrogate pairs. */
export function notificationPreview(value: string | null | undefined, limit = 320): string {
  const text = (value ?? "").replace(/\p{Cc}/gu, " ").replace(/\s+/gu, " ").trim();
  const characters = Array.from(text);
  return characters.length > limit ? `${characters.slice(0, limit - 1).join("")}…` : text;
}

export function pushNotificationContent(notification: { title: string; body?: string | null }) {
  return {
    title: notificationPreview(notification.title, 120) || "KLTN ERP",
    body: notificationPreview(notification.body) || undefined,
  };
}

export function taskAssignmentAggregateContent(item: { title: string; count: number; link: string | null }) {
  return {
    title: item.count === 1 ? "Bạn được giao công việc mới" : `Bạn được giao ${item.count} công việc mới`,
    body: item.count === 1 ? item.title : `${item.title} · Và ${item.count - 1} công việc khác.`,
    link: item.count === 1 ? item.link : "/notifications/digest?kind=assigned",
  };
}
