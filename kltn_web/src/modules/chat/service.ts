import { ChatMessageType, Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { deleteFile, saveFile } from "@/lib/storage";
import { validateUploadBatch } from "@/lib/storage/constants";
import { createGoogleMeetSpace } from "@/modules/google/meet";
import {
  buildDirectConversationKey,
  getChatAttachmentContentType,
  isAllowedChatAttachment,
} from "./constants";
import { publishChatEvent } from "./realtime";
import { NotificationService } from "@/modules/notifications/service";
import { notificationPreview } from "@/modules/notifications/push-content";
import type { ChatAttachmentPageInput, ChatMessagePageInput, CreateGroupMeetInput } from "./validation";

const chatUserSelect = {
  id: true,
  name: true,
  email: true,
  department: { select: { name: true } },
  position: { select: { name: true } },
  employeeProfile: { select: { code: true, avatarKey: true, updatedAt: true } },
} satisfies Prisma.UserSelect;

const messageSelect = {
  id: true,
  conversationId: true,
  senderId: true,
  type: true,
  content: true,
  createdAt: true,
  updatedAt: true,
  sender: {
    select: {
      id: true,
      name: true,
      employeeProfile: { select: { avatarKey: true, updatedAt: true } },
    },
  },
  attachments: {
    select: {
      id: true,
      originalName: true,
      contentType: true,
      size: true,
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.ChatMessageSelect;

const directConversationSelect = {
  id: true,
  lastMessageAt: true,
  createdAt: true,
  participants: {
    select: { user: { select: chatUserSelect } },
  },
} satisfies Prisma.ChatConversationSelect;

type ChatUserRecord = Prisma.UserGetPayload<{ select: typeof chatUserSelect }>;
type ChatMessageRecord = Prisma.ChatMessageGetPayload<{ select: typeof messageSelect }>;

export type ChatUploadFile = {
  buffer: Buffer;
  name: string;
  contentType: string;
  size: number;
};

type StoredChatAttachment = {
  originalName: string;
  storageKey: string;
  contentType: string;
  size: number;
  uploadedById: string;
};

function toChatMessage(message: ChatMessageRecord) {
  const senderAvatarUrl = message.sender ? getAvatarUrl(message.sender) : null;
  return {
    ...message,
    sender: message.sender
      ? {
          id: message.sender.id,
          name: message.sender.name,
          ...(senderAvatarUrl ? { avatarUrl: senderAvatarUrl } : {}),
        }
      : null,
    attachments: message.attachments.map((attachment) => ({
      ...attachment,
      url: `/api/chat/attachments/${encodeURIComponent(attachment.id)}`,
      downloadUrl: `/api/chat/attachments/${encodeURIComponent(attachment.id)}?download=1`,
    })),
  };
}

function toChatUser(user: ChatUserRecord) {
  const avatarUrl = getAvatarUrl(user);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    employeeCode: user.employeeProfile?.code ?? null,
    department: user.department?.name ?? null,
    position: user.position?.name ?? null,
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}

function getAvatarUrl(user: {
  id: string;
  employeeProfile?: { avatarKey: string | null; updatedAt: Date } | null;
}): string | null {
  if (!user.employeeProfile?.avatarKey) return null;
  return `/api/users/${encodeURIComponent(user.id)}/avatar?v=${user.employeeProfile.updatedAt.getTime()}`;
}

export async function assertActiveChatUser(userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, active: true, deletedAt: null },
    select: { id: true },
  });

  if (!user) {
    throw new NotFoundError("Tài khoản không tồn tại hoặc đã ngừng hoạt động.");
  }
}

export async function assertChatMembership(userId: string, conversationId: string) {
  await assertActiveChatUser(userId);

  const membership = await prisma.chatParticipant.findUnique({
    where: {
      conversationId_userId: { conversationId, userId },
    },
    select: { id: true },
  });

  if (!membership) {
    // Trả 404 để không làm lộ sự tồn tại của hội thoại cho người ngoài.
    throw new NotFoundError("Không tìm thấy cuộc hội thoại.");
  }
}

export async function searchActiveChatEmployees(currentUserId: string, query: string) {
  await assertActiveChatUser(currentUserId);

  const users = await prisma.user.findMany({
    where: {
      id: { not: currentUserId },
      active: true,
      deletedAt: null,
      ...(query ? { OR: [
        { name: { contains: query, mode: "insensitive" } },
        { email: { contains: query, mode: "insensitive" } },
        { employeeProfile: { code: { contains: query, mode: "insensitive" } } },
      ] } : {}),
    },
    select: chatUserSelect,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 10,
  });

  return users.map(toChatUser);
}

export async function getOrCreateDirectConversation(currentUserId: string, recipientId: string) {
  await assertActiveChatUser(currentUserId);

  if (currentUserId === recipientId) {
    throw new ValidationError("Không thể tạo cuộc hội thoại với chính mình.");
  }

  const recipient = await prisma.user.findFirst({
    where: { id: recipientId, active: true, deletedAt: null },
    select: { id: true },
  });
  if (!recipient) {
    throw new NotFoundError("Nhân viên không tồn tại hoặc đã ngừng hoạt động.");
  }

  const directKey = buildDirectConversationKey(currentUserId, recipientId);
  let conversation;
  try {
    conversation = await prisma.chatConversation.upsert({
      where: { directKey },
      update: {},
      create: {
        directKey,
        createdById: currentUserId,
        participants: {
          create: [{ userId: currentUserId }, { userId: recipientId }],
        },
      },
      select: directConversationSelect,
    });
  } catch (error) {
    // Hai người có thể mở chat cùng lúc; directKey unique là nguồn sự thật sau cuộc đua tạo mới.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      throw error;
    }
    conversation = await prisma.chatConversation.findUnique({
      where: { directKey },
      select: directConversationSelect,
    });
    if (!conversation) {
      throw error;
    }
  }

  const participant = conversation.participants.find(
    (item) => item.user.id !== currentUserId,
  )?.user;

  return {
    id: conversation.id,
    participant: participant ? toChatUser(participant) : null,
    lastMessageAt: conversation.lastMessageAt,
    createdAt: conversation.createdAt,
  };
}

export async function getChatConversation(currentUserId: string, conversationId: string) {
  await assertChatMembership(currentUserId, conversationId);
  const conversation = await prisma.chatConversation.findUnique({
    where: { id: conversationId }, select: directConversationSelect,
  });
  if (!conversation) throw new NotFoundError("Không tìm thấy cuộc hội thoại.");
  const participant = conversation.participants.find(item => item.user.id !== currentUserId)?.user;
  return {
    id: conversation.id, participant: participant ? toChatUser(participant) : null,
    lastMessageAt: conversation.lastMessageAt, createdAt: conversation.createdAt,
  };
}

export async function listChatConversations(currentUserId: string, page?: { offset: number; limit: number }) {
  await assertActiveChatUser(currentUserId);

  const conversations = await prisma.chatConversation.findMany({
    ...(page ? { skip: page.offset, take: page.limit } : {}),
    where: { participants: { some: { userId: currentUserId } } },
    select: {
      id: true,
      lastMessageAt: true,
      createdAt: true,
      participants: {
        where: { userId: { not: currentUserId } },
        select: { user: { select: chatUserSelect } },
      },
      messages: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
        select: messageSelect,
      },
    },
    orderBy: [
      { lastMessageAt: { sort: "desc", nulls: "last" } },
      { updatedAt: "desc" }, { id: "desc" },
    ],
  });

  return conversations.map((conversation) => ({
    id: conversation.id,
    participant: conversation.participants[0]?.user
      ? toChatUser(conversation.participants[0].user)
      : null,
    lastMessage: conversation.messages[0] ? toChatMessage(conversation.messages[0]) : null,
    lastMessageAt: conversation.lastMessageAt,
    createdAt: conversation.createdAt,
  }));
}

export async function listChatMessages(
  currentUserId: string,
  conversationId: string,
  input: ChatMessagePageInput & { after?: string },
) {
  await assertChatMembership(currentUserId, conversationId);

  let boundary: Prisma.ChatMessageWhereInput | undefined;
  const cursor = input.after ?? input.cursor;
  if (cursor) {
    const cursorMessage = await prisma.chatMessage.findFirst({
      where: { id: cursor, conversationId },
      select: { id: true, createdAt: true },
    });
    if (!cursorMessage) {
      throw new ValidationError("Con trỏ phân trang không hợp lệ.");
    }

    boundary = {
      OR: [
        { createdAt: input.after ? { gt: cursorMessage.createdAt } : { lt: cursorMessage.createdAt } },
        { createdAt: cursorMessage.createdAt, id: input.after ? { gt: cursorMessage.id } : { lt: cursorMessage.id } },
      ],
    };
  }

  const rows = await prisma.chatMessage.findMany({
    where: {
      conversationId,
      ...(boundary ?? {}),
    },
    select: messageSelect,
    orderBy: [{ createdAt: input.after ? "asc" : "desc" }, { id: input.after ? "asc" : "desc" }],
    take: input.limit + 1,
  });

  const hasMore = rows.length > input.limit;
  const pageRows = hasMore ? rows.slice(0, input.limit) : rows;
  const nextCursor = hasMore ? pageRows.at(-1)?.id ?? null : null;

  return {
    items: (input.after ? pageRows : pageRows.reverse()).map((message) => ({
      ...toChatMessage(message),
      isMine: message.senderId === currentUserId,
    })),
    nextCursor,
  };
}

export async function listChatAttachments(currentUserId: string, conversationId: string, input: ChatAttachmentPageInput) {
  await assertChatMembership(currentUserId, conversationId);
  const scope = { message: { conversationId, ...(input.senderId ? { senderId: input.senderId } : {}) } } satisfies Prisma.ChatAttachmentWhereInput;
  let boundary: Prisma.ChatAttachmentWhereInput = {};
  if (input.cursor) {
    const cursor = await prisma.chatAttachment.findFirst({
      where: { id: input.cursor, ...scope }, select: { id: true, createdAt: true },
    });
    if (!cursor) throw new ValidationError("Con trỏ phân trang không hợp lệ.");
    boundary = { OR: [
      { createdAt: { lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { lt: cursor.id } },
    ] };
  }
  const [rows, totalItems, senderMessages] = await Promise.all([
    prisma.chatAttachment.findMany({
      where: { ...scope, ...boundary },
      select: { id: true, originalName: true, contentType: true, size: true, createdAt: true, messageId: true,
        message: { select: { sender: { select: { id: true, name: true } } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: input.limit + 1,
    }),
    prisma.chatAttachment.count({ where: scope }),
    prisma.chatMessage.findMany({
      where: { conversationId, senderId: { not: null }, attachments: { some: {} } },
      distinct: ["senderId"], select: { sender: { select: { id: true, name: true } } },
    }),
  ]);
  const hasMore = rows.length > input.limit;
  const page = rows.slice(0, input.limit);
  const senders = senderMessages.flatMap(message => message.sender ? [message.sender] : []).sort((a, b) => a.name.localeCompare(b.name, "vi") || a.id.localeCompare(b.id));
  return { totalItems, senders, nextCursor: hasMore ? page.at(-1)?.id ?? null : null,
    items: page.map(({ message, ...file }) => ({ ...file, createdAt: file.createdAt.toISOString(), sender: message.sender,
      url: `/api/chat/attachments/${encodeURIComponent(file.id)}`,
      downloadUrl: `/api/chat/attachments/${encodeURIComponent(file.id)}?download=1`,
    })),
  };
}

export async function sendChatMessage(
  currentUserId: string,
  conversationId: string,
  content: string,
  clientMessageId?: string,
) {
  await assertChatMembership(currentUserId, conversationId);
  const messageId = retryMessageId(currentUserId, conversationId, clientMessageId);
  const existing = await replayMessage(messageId, currentUserId, conversationId, content, []);
  return existing ?? persistChatMessage(currentUserId, conversationId, ChatMessageType.TEXT, content, undefined, [], messageId);
}

export async function sendChatMessageWithAttachments(
  currentUserId: string,
  conversationId: string,
  content: string,
  files: ChatUploadFile[],
  clientMessageId?: string,
) {
  await assertChatMembership(currentUserId, conversationId);

  const validation = validateUploadBatch(files);
  if (!validation.valid) throw new ValidationError(validation.error);

  for (const file of files) {
    if (!isAllowedChatAttachment(file.name, file.contentType)) {
      throw new ValidationError(`Tệp "${file.name}" không thuộc định dạng được hỗ trợ.`);
    }
  }

  const messageId = retryMessageId(currentUserId, conversationId, clientMessageId);
  const existing = await replayMessage(messageId, currentUserId, conversationId, content,
    files.map(file => ({ originalName: file.name, size: file.size, contentType: getChatAttachmentContentType(file.name, file.contentType) })));
  if (existing) return existing;

  const storedAttachments: StoredChatAttachment[] = [];
  try {
    for (const file of files) {
      const contentType = getChatAttachmentContentType(file.name, file.contentType);
      const stored = await saveFile(file.buffer, file.name, {
        contentType,
        folder: `chat/${conversationId}`,
        metadata: {
          conversationId,
          uploadedById: currentUserId,
        },
      });
      storedAttachments.push({
        originalName: file.name,
        storageKey: stored.storageKey,
        contentType,
        size: file.size,
        uploadedById: currentUserId,
      });
    }

    return await persistChatMessage(
      currentUserId,
      conversationId,
      ChatMessageType.TEXT,
      content,
      undefined,
      storedAttachments,
      messageId,
    );
  } catch (error) {
    await Promise.allSettled(
      storedAttachments.map((attachment) => deleteFile(attachment.storageKey)),
    );
    throw error;
  }
}

export async function getChatAttachmentForDownload(currentUserId: string, attachmentId: string) {
  await assertActiveChatUser(currentUserId);
  const attachment = await prisma.chatAttachment.findFirst({
    where: {
      id: attachmentId,
      message: {
        conversation: {
          participants: { some: { userId: currentUserId } },
        },
      },
    },
    select: {
      storageKey: true,
      originalName: true,
      contentType: true,
      size: true,
    },
  });
  if (!attachment) throw new NotFoundError("Không tìm thấy tệp đính kèm.");
  return attachment;
}

function retryMessageId(userId: string, conversationId: string, clientMessageId?: string) {
  return clientMessageId ? `chat-${createHash("sha256").update(JSON.stringify([userId, conversationId, clientMessageId])).digest("hex")}` : undefined;
}

type RetryAttachment = { originalName: string; size: number; contentType: string };
async function replayMessage(messageId: string | undefined, userId: string, conversationId: string, content: string, attachments: RetryAttachment[]) {
  if (!messageId) return null;
  const existing = await prisma.chatMessage.findUnique({ where: { id: messageId }, select: messageSelect });
  if (!existing) return null;
  const signature = (files: RetryAttachment[]) => JSON.stringify(files.map(file =>
    JSON.stringify([file.originalName, file.size, file.contentType])).sort());
  if (existing.senderId !== userId || existing.conversationId !== conversationId || existing.type !== ChatMessageType.TEXT ||
      existing.content !== content || signature(existing.attachments) !== signature(attachments)) {
    throw new ConflictError("Mã gửi tin nhắn đã được sử dụng cho nội dung khác. Vui lòng tải lại hội thoại.");
  }
  return toChatMessage(existing);
}

async function persistChatMessage(
  currentUserId: string,
  conversationId: string,
  type: ChatMessageType,
  content: string,
  auditDetail?: string,
  attachments: StoredChatAttachment[] = [],
  messageId?: string,
) {
  const sentAt = new Date();

  const result = await prisma.$transaction(async (tx) => {
    const message = await tx.chatMessage.create({
      data: {
        ...(messageId ? { id: messageId } : {}),
        conversationId,
        senderId: currentUserId,
        type,
        content,
        createdAt: sentAt,
        attachments: attachments.length > 0
          ? { create: attachments }
          : undefined,
      },
      select: messageSelect,
    });

    await tx.chatConversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: sentAt },
      select: { id: true },
    });

    const participants = await tx.chatParticipant.findMany({
      where: {
        conversationId,
        user: { active: true, deletedAt: null },
      },
      select: { userId: true },
    });

    if (type === ChatMessageType.MEET_INVITE) {
      await tx.auditLog.create({
        data: {
          userId: currentUserId,
          action: "chat.meet.create",
          entityType: "ChatConversation",
          entityId: conversationId,
          detail: auditDetail ?? JSON.stringify({ messageId: message.id }),
        },
      });
    }

    if (attachments.length > 0) {
      await tx.auditLog.create({
        data: {
          userId: currentUserId,
          action: "chat.attachment.upload",
          entityType: "ChatConversation",
          entityId: conversationId,
          detail: JSON.stringify({
            messageId: message.id,
            files: attachments.map((attachment) => attachment.originalName),
          }),
        },
      });
    }

    return { message, participantIds: participants.map((participant) => participant.userId) };
  }).catch(async error => {
    if (messageId && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await replayMessage(messageId, currentUserId, conversationId, content, attachments);
      if (existing) {
        await Promise.allSettled(attachments.map(file => deleteFile(file.storageKey)));
        return { duplicate: existing };
      }
    }
    throw error;
  });

  if ("duplicate" in result) return result.duplicate;

  return announceChatMessage(result.message, result.participantIds, currentUserId);
}

async function announceChatMessage(record: ChatMessageRecord, participantIds: string[], currentUserId: string) {
  const message = toChatMessage(record);
  for (const participantId of new Set(participantIds)) {
    publishChatEvent(participantId, {
      type: "message.created",
      message: {
        ...message,
        createdAt: message.createdAt.toISOString(),
        updatedAt: message.updatedAt.toISOString(),
        isMine: message.senderId === participantId,
      },
    });
  }

  const senderName = notificationPreview(message.sender?.name, 80) || "Đồng nghiệp";
  const isMeeting = message.type === ChatMessageType.MEET_INVITE;
  const text = notificationPreview(message.content);
  const filenames = message.attachments.slice(0, 2).map(file => notificationPreview(file.originalName, 80)).join(", ");
  const files = filenames ? `${filenames}${message.attachments.length > 2 ? ` và ${message.attachments.length - 2} tệp khác` : ""}` : "";
  await NotificationService.emit({ type: "CHAT_MESSAGE", recipientIds: participantIds,
    excludeActorId: currentUserId,
    title: `${senderName} ${isMeeting ? "mời bạn họp" : !text && files ? "gửi tệp đính kèm" : "gửi tin nhắn"}`,
    body: isMeeting ? "Lời mời Google Meet. Nhấn để tham gia." : notificationPreview([text, files && `Tệp: ${files}`].filter(Boolean).join(" · ")),
    link: `/messages?conversation=${encodeURIComponent(message.conversationId)}`, entityType: "ChatMessage", entityId: message.id,
    dedupeKey: `chat-message:${message.id}` });
  return { ...message, isMine: true };
}

export async function createMeetInvitation(currentUserId: string, conversationId: string) {
  await assertChatMembership(currentUserId, conversationId);
  const space = await createGoogleMeetSpace(currentUserId);
  const message = await persistChatMessage(
    currentUserId,
    conversationId,
    ChatMessageType.MEET_INVITE,
    space.meetingUri,
    JSON.stringify({ spaceName: space.name }),
  );
  return message;
}

export async function createGroupMeetInvitation(currentUserId: string, input: CreateGroupMeetInput) {
  if (input.recipientIds.includes(currentUserId)) {
    throw new ValidationError("Bạn đã là người tổ chức, hãy chọn những người khác để mời.");
  }

  const recipients = input.recipientIds.map(userId => ({
    userId,
    directKey: buildDirectConversationKey(currentUserId, userId),
  })).sort((a, b) => a.directKey.localeCompare(b.directKey));
  const rootId = `meet-${createHash("sha256").update(JSON.stringify([currentUserId, input.requestId])).digest("hex")}`;

  const result = await prisma.$transaction(async tx => {
    const activeUsers = await tx.user.count({
      where: { id: { in: [currentUserId, ...input.recipientIds] }, active: true, deletedAt: null },
    });
    if (activeUsers !== recipients.length + 1) {
      throw new NotFoundError("Một tài khoản không tồn tại hoặc đã ngừng hoạt động. Vui lòng kiểm tra lại danh sách mời.");
    }

    // Serialize retries of this request before allocating the external Meet room.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${rootId}, 0))`;
    const conversationSelect = { directKey: true } as const;
    const existing = await tx.chatMessage.findUnique({
      where: { id: rootId },
      select: {
        content: true,
        conversation: { select: conversationSelect },
        meetingInviteCopies: { select: { conversation: { select: conversationSelect } } },
      },
    });
    if (existing) {
      const keys = new Set([existing.conversation, ...existing.meetingInviteCopies.map(copy => copy.conversation)]
        .map(conversation => conversation.directKey));
      if (keys.size !== recipients.length || recipients.some(recipient => !keys.has(recipient.directKey))) {
        throw new ConflictError("Lời mời này đã được gửi cho một danh sách khác. Vui lòng tạo lời mời mới.");
      }
      return { url: existing.content, messages: [] };
    }

    const space = await createGoogleMeetSpace(currentUserId, AbortSignal.timeout(15_000));
    const sentAt = new Date();
    const messages: { record: ChatMessageRecord; recipientId: string }[] = [];
    // Acquire conversation locks in the same order for overlapping groups.
    for (const { directKey, userId } of recipients) {
      await tx.chatConversation.createMany({
        data: [{ directKey, createdById: currentUserId }], skipDuplicates: true,
      });
      const { id: conversationId } = await tx.chatConversation.findUniqueOrThrow({
        where: { directKey }, select: { id: true },
      });
      await tx.chatParticipant.createMany({
        data: [{ conversationId, userId: currentUserId }, { conversationId, userId }], skipDuplicates: true,
      });
      const record = await tx.chatMessage.create({
        data: {
          ...(messages.length === 0 ? { id: rootId } : { meetingInviteRootId: rootId }),
          conversationId,
          senderId: currentUserId,
          type: ChatMessageType.MEET_INVITE,
          content: space.meetingUri,
          createdAt: sentAt,
        },
        select: messageSelect,
      });
      await tx.chatConversation.updateMany({
        where: { id: conversationId, OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: sentAt } }] },
        data: { lastMessageAt: sentAt },
      });
      messages.push({ record, recipientId: userId });
    }
    await tx.auditLog.create({ data: {
      userId: currentUserId,
      action: "chat.meet.create",
      entityType: "ChatMessage",
      entityId: rootId,
      detail: JSON.stringify({ spaceName: space.name, recipientIds: input.recipientIds }),
    } });
    return { url: space.meetingUri, messages };
  }, { timeout: 40_000 });

  await Promise.all(result.messages.map(({ record, recipientId }) =>
    announceChatMessage(record, [currentUserId, recipientId], currentUserId)));

  return { inviteId: rootId, url: result.url, recipientCount: recipients.length };
}
