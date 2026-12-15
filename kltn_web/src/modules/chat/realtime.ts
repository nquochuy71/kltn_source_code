import { EventEmitter } from "node:events";
import type { ChatRealtimeEvent } from "./types";

const globalRealtime = globalThis as unknown as {
  __internalChatBus?: EventEmitter;
};

function getChatBus() {
  if (!globalRealtime.__internalChatBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0);
    globalRealtime.__internalChatBus = emitter;
  }
  return globalRealtime.__internalChatBus;
}

const userChannel = (userId: string) => `chat:${userId}`;

export function publishChatEvent(userId: string, event: ChatRealtimeEvent) {
  const listeners = getChatBus().listeners(userChannel(userId));
  for (const listener of listeners) {
    try {
      (listener as (payload: ChatRealtimeEvent) => void)(event);
    } catch {
      // Kết nối SSE hỏng không được làm thất bại tin nhắn đã lưu trong DB.
    }
  }
}

export function subscribeChatEvents(
  userId: string,
  callback: (event: ChatRealtimeEvent) => void,
) {
  const channel = userChannel(userId);
  const bus = getChatBus();
  bus.on(channel, callback);
  return () => bus.off(channel, callback);
}
