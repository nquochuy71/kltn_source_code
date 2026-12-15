/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/modules/notifications/service", () => ({ NotificationService: { emit: vi.fn().mockResolvedValue(undefined) } }));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    chatParticipant: {
      findUnique: vi.fn(),
    },
    chatConversation: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    chatMessage: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    chatAttachment: {
      findFirst: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/modules/google/meet", () => ({
  createGoogleMeetSpace: vi.fn(),
}));

vi.mock("@/lib/storage", () => ({
  saveFile: vi.fn(),
  deleteFile: vi.fn(),
}));

import { prisma } from "@/lib/db";
import { NotificationService } from "@/modules/notifications/service";
import { createGoogleMeetSpace } from "@/modules/google/meet";
import { deleteFile, saveFile } from "@/lib/storage";
import { subscribeChatEvents } from "../realtime";
import {
  assertChatMembership,
  createMeetInvitation,
  getOrCreateDirectConversation,
  listChatMessages,
  sendChatMessage,
  sendChatMessageWithAttachments,
} from "../service";

const db = prisma as any;

describe("chat service authorization", () => {
  beforeEach(() => vi.clearAllMocks());

  it("không cho người ngoài truy cập hội thoại dù biết mã", async () => {
    db.user.findFirst.mockResolvedValue({ id: "user-c" });
    db.chatParticipant.findUnique.mockResolvedValue(null);

    await expect(assertChatMembership("user-c", "conversation-ab")).rejects.toMatchObject({
      code: "NOT_FOUND",
      httpStatus: 404,
    });
    expect(db.chatParticipant.findUnique).toHaveBeenCalledWith({
      where: {
        conversationId_userId: {
          conversationId: "conversation-ab",
          userId: "user-c",
        },
      },
      select: { id: true },
    });
  });

  it("không cho tạo hội thoại với chính mình", async () => {
    db.user.findFirst.mockResolvedValue({ id: "user-a" });

    await expect(getOrCreateDirectConversation("user-a", "user-a")).rejects.toMatchObject({
      code: "VALIDATION",
      httpStatus: 422,
    });
    expect(db.chatConversation.upsert).not.toHaveBeenCalled();
  });

  it("từ chối cursor không thuộc đúng hội thoại", async () => {
    db.user.findFirst.mockResolvedValue({ id: "user-a" });
    db.chatParticipant.findUnique.mockResolvedValue({ id: "participant-a" });
    db.chatMessage.findFirst.mockResolvedValue(null);

    await expect(
      listChatMessages("user-a", "conversation-ab", { cursor: "foreign-message", limit: 20 }),
    ).rejects.toMatchObject({ code: "VALIDATION", httpStatus: 422 });
  });

  it("đánh dấu đúng phía gửi và trả tin nhắn theo thứ tự thời gian", async () => {
    db.user.findFirst.mockResolvedValue({ id: "user-a" });
    db.chatParticipant.findUnique.mockResolvedValue({ id: "participant-a" });
    db.chatMessage.findMany.mockResolvedValue([
      {
        id: "message-2",
        conversationId: "conversation-ab",
        senderId: "user-b",
        type: "TEXT",
        content: "Tin mới",
        createdAt: new Date("2026-09-27T02:00:00.000Z"),
        updatedAt: new Date("2026-09-27T02:00:00.000Z"),
        sender: { id: "user-b", name: "Bình" },
        attachments: [],
      },
      {
        id: "message-1",
        conversationId: "conversation-ab",
        senderId: "user-a",
        type: "TEXT",
        content: "Tin cũ",
        createdAt: new Date("2026-09-27T01:00:00.000Z"),
        updatedAt: new Date("2026-09-27T01:00:00.000Z"),
        sender: { id: "user-a", name: "An" },
        attachments: [],
      },
    ]);

    const page = await listChatMessages("user-a", "conversation-ab", { limit: 20 });

    expect(page.items.map((item) => [item.id, item.isMine])).toEqual([
      ["message-1", true],
      ["message-2", false],
    ]);
    expect(page.nextCursor).toBeNull();
  });

  it("lấy người gửi từ phiên đăng nhập và cập nhật thời điểm tin cuối trong transaction", async () => {
    db.user.findFirst.mockResolvedValue({ id: "user-a" });
    db.chatParticipant.findUnique.mockResolvedValue({ id: "participant-a" });

    const createdMessage = {
      id: "message-1",
      conversationId: "conversation-ab",
      senderId: "user-a",
      type: "TEXT",
      content: "Xin chào",
      createdAt: new Date(),
      updatedAt: new Date(),
      sender: { id: "user-a", name: "An" },
      attachments: [],
    };
    const tx = {
      chatMessage: { create: vi.fn().mockResolvedValue(createdMessage) },
      chatConversation: { update: vi.fn().mockResolvedValue({ id: "conversation-ab" }) },
      chatParticipant: {
        findMany: vi.fn().mockResolvedValue([{ userId: "user-a" }, { userId: "user-b" }]),
      },
    };
    db.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));

    const events: unknown[] = [];
    const unsubscribe = subscribeChatEvents("user-b", (event) => events.push(event));

    await expect(sendChatMessage("user-a", "conversation-ab", "Xin chào")).resolves.toEqual({
      ...createdMessage,
      isMine: true,
    });
    unsubscribe();
    expect(NotificationService.emit).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "CHAT_MESSAGE", title: "An gửi tin nhắn", body: "Xin chào",
      excludeActorId: "user-a", recipientIds: ["user-a", "user-b"],
      link: "/messages?conversation=conversation-ab", entityType: "ChatMessage", entityId: "message-1",
    }));
    expect(tx.chatMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          conversationId: "conversation-ab",
          senderId: "user-a",
          content: "Xin chào",
          type: "TEXT",
        }),
      }),
    );
    expect(tx.chatConversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "conversation-ab" },
        data: { lastMessageAt: expect.any(Date) },
      }),
    );
    expect(tx.chatParticipant.findMany).toHaveBeenCalledWith({
      where: {
        conversationId: "conversation-ab",
        user: { active: true, deletedAt: null },
      },
      select: { userId: true },
    });
    expect(events).toEqual([
      expect.objectContaining({
        type: "message.created",
        message: expect.objectContaining({ id: "message-1", isMine: false }),
      }),
    ]);
  });

  it("lưu lời mời Meet như một tin nhắn và phát realtime cho đối phương", async () => {
    db.user.findFirst.mockResolvedValue({ id: "user-a" });
    db.chatParticipant.findUnique.mockResolvedValue({ id: "participant-a" });
    vi.mocked(createGoogleMeetSpace).mockResolvedValue({
      name: "spaces/abc",
      meetingUri: "https://meet.google.com/abc-defg-hij",
      meetingCode: "abc-defg-hij",
    });

    const createdMessage = {
      id: "meet-message-1",
      conversationId: "conversation-ab",
      senderId: "user-a",
      type: "MEET_INVITE",
      content: "https://meet.google.com/abc-defg-hij",
      createdAt: new Date(),
      updatedAt: new Date(),
      sender: { id: "user-a", name: "An" },
      attachments: [],
    };
    const tx = {
      chatMessage: { create: vi.fn().mockResolvedValue(createdMessage) },
      chatConversation: { update: vi.fn().mockResolvedValue({ id: "conversation-ab" }) },
      chatParticipant: {
        findMany: vi.fn().mockResolvedValue([{ userId: "user-a" }, { userId: "user-b" }]),
      },
      auditLog: { create: vi.fn().mockResolvedValue({ id: "audit-1" }) },
    };
    db.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));

    const events: unknown[] = [];
    const unsubscribe = subscribeChatEvents("user-b", (event) => events.push(event));
    await expect(createMeetInvitation("user-a", "conversation-ab")).resolves.toEqual({
      ...createdMessage,
      isMine: true,
    });
    unsubscribe();
    expect(NotificationService.emit).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "CHAT_MESSAGE", title: "An mời bạn họp", body: "Lời mời Google Meet. Nhấn để tham gia.",
      excludeActorId: "user-a", link: "/messages?conversation=conversation-ab", entityId: "meet-message-1",
    }));

    expect(tx.chatMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "MEET_INVITE",
          content: "https://meet.google.com/abc-defg-hij",
        }),
      }),
    );
    expect(events).toEqual([
      expect.objectContaining({
        message: expect.objectContaining({ type: "MEET_INVITE", isMine: false }),
      }),
    ]);
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "chat.meet.create" }),
      }),
    );
  });

  it.each(["", "Anh xem hồ sơ giúp em"])("lưu tệp và phát đúng thông báo khi nội dung là %s", async (content) => {
    db.user.findFirst.mockResolvedValue({ id: "user-a" });
    db.chatParticipant.findUnique.mockResolvedValue({ id: "participant-a" });
    vi.mocked(saveFile).mockResolvedValue({
      storageKey: "chat/conversation-ab/report-key.pdf",
      driver: "s3",
      size: 1024,
      contentType: "application/pdf",
    });

    const attachment = {
      id: "attachment-1",
      originalName: "bao-cao.pdf",
      contentType: "application/pdf",
      size: 1024,
    };
    const createdMessage = {
      id: "message-file-1",
      conversationId: "conversation-ab",
      senderId: "user-a",
      type: "TEXT",
      content,
      createdAt: new Date(),
      updatedAt: new Date(),
      sender: { id: "user-a", name: "An" },
      attachments: [attachment],
    };
    const tx = {
      chatMessage: { create: vi.fn().mockResolvedValue(createdMessage) },
      chatConversation: { update: vi.fn().mockResolvedValue({ id: "conversation-ab" }) },
      chatParticipant: {
        findMany: vi.fn().mockResolvedValue([{ userId: "user-a" }, { userId: "user-b" }]),
      },
      auditLog: { create: vi.fn().mockResolvedValue({ id: "audit-file-1" }) },
    };
    db.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));

    await expect(sendChatMessageWithAttachments("user-a", "conversation-ab", content, [{
      buffer: Buffer.from("pdf"),
      name: "bao-cao.pdf",
      contentType: "application/pdf",
      size: 1024,
    }])).resolves.toEqual(expect.objectContaining({
      id: "message-file-1",
      isMine: true,
      attachments: [expect.objectContaining({
        id: "attachment-1",
        downloadUrl: "/api/chat/attachments/attachment-1?download=1",
      })],
    }));

    expect(saveFile).toHaveBeenCalledWith(
      expect.any(Buffer),
      "bao-cao.pdf",
      expect.objectContaining({ folder: "chat/conversation-ab", contentType: "application/pdf" }),
    );
    expect(tx.chatMessage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        attachments: {
          create: [expect.objectContaining({
            originalName: "bao-cao.pdf",
            storageKey: "chat/conversation-ab/report-key.pdf",
          })],
        },
      }),
    }));
    expect(deleteFile).not.toHaveBeenCalled();
    expect(NotificationService.emit).toHaveBeenLastCalledWith(expect.objectContaining({
      title: content ? "An gửi tin nhắn" : "An gửi tệp đính kèm",
      body: content ? `${content} · Tệp: bao-cao.pdf` : "Tệp: bao-cao.pdf",
      entityId: "message-file-1", link: "/messages?conversation=conversation-ab", excludeActorId: "user-a",
    }));
  });
});
