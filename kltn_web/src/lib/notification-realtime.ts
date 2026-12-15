import { EventEmitter } from "node:events";

export type NotificationPayload = {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  type: string;
  createdAt: Date;
};

export type NotificationEvent = {
  type: "notification";
  notification: NotificationPayload;
};

// Singleton qua globalThis để sống qua HMR (Next.js dev) và mọi module instance
const g = globalThis as unknown as { __notifBus?: EventEmitter };

function getBus(): EventEmitter {
  if (!g.__notifBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0); // Không giới hạn số lượng client listeners
    g.__notifBus = emitter;
  }
  return g.__notifBus;
}

const userChannel = (userId: string) => `notification:${userId}`;

/**
 * Phát sự kiện thông báo realtime tới toàn bộ kết nối SSE đang mở của userId
 */
export function publishNotification(userId: string, notification: NotificationPayload): void {
  getBus().emit(userChannel(userId), {
    type: "notification",
    notification,
  } satisfies NotificationEvent);
}

/**
 * Đăng ký lắng nghe thông báo của một userId cụ thể. Trả về hàm huỷ lắng nghe.
 */
export function subscribeNotification(
  userId: string,
  cb: (e: NotificationEvent) => void
): () => void {
  const ch = userChannel(userId);
  const bus = getBus();
  bus.on(ch, cb);
  return () => {
    bus.off(ch, cb);
  };
}
