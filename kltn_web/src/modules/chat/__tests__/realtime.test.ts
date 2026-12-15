import { describe, expect, it, vi } from "vitest";
import { publishChatEvent, subscribeChatEvents } from "../realtime";
import type { ChatRealtimeEvent } from "../types";

function event(id: string): ChatRealtimeEvent {
  return {
    type: "message.created",
    message: {
      id,
      conversationId: "conversation-ab",
      senderId: "user-a",
      type: "TEXT",
      content: "Xin chào",
      createdAt: "2026-09-27T01:00:00.000Z",
      updatedAt: "2026-09-27T01:00:00.000Z",
      sender: { id: "user-a", name: "An" },
      attachments: [],
      isMine: false,
    },
  };
}

describe("chat realtime bus", () => {
  it("chỉ phát sự kiện tới đúng người dùng", () => {
    const userA = vi.fn();
    const userB = vi.fn();
    const unsubscribeA = subscribeChatEvents("realtime-user-a", userA);
    const unsubscribeB = subscribeChatEvents("realtime-user-b", userB);

    publishChatEvent("realtime-user-b", event("message-1"));

    expect(userA).not.toHaveBeenCalled();
    expect(userB).toHaveBeenCalledOnce();
    unsubscribeA();
    unsubscribeB();
  });

  it("ngừng phát sau khi hủy đăng ký", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeChatEvents("realtime-user-c", listener);
    unsubscribe();

    publishChatEvent("realtime-user-c", event("message-2"));

    expect(listener).not.toHaveBeenCalled();
  });

  it("listener lỗi không chặn kết nối khác", () => {
    const broken = vi.fn(() => {
      throw new Error("connection closed");
    });
    const healthy = vi.fn();
    const unsubscribeBroken = subscribeChatEvents("realtime-user-d", broken);
    const unsubscribeHealthy = subscribeChatEvents("realtime-user-d", healthy);

    expect(() => publishChatEvent("realtime-user-d", event("message-3"))).not.toThrow();
    expect(healthy).toHaveBeenCalledOnce();
    unsubscribeBroken();
    unsubscribeHealthy();
  });
});
