import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { assertActiveChatUser, assertChatMembership } from "./service";

export async function getChatUnreadState(userId: string) {
  await assertActiveChatUser(userId);
  // One query over all memberships, independent of inbox pagination. Own/system messages never count.
  const conversations = await prisma.$queryRaw<{ id: string; unreadCount: number }[]>(Prisma.sql`
    SELECT p."conversationId" AS id, COUNT(m.id)::int AS "unreadCount"
    FROM chat_participants p JOIN chat_messages m ON m."conversationId" = p."conversationId"
    WHERE p."userId" = ${userId} AND m."senderId" IS DISTINCT FROM ${userId} AND m.type <> 'SYSTEM'
      AND (p."lastReadAt" IS NULL OR m."createdAt" > p."lastReadAt"
        OR (m."createdAt" = p."lastReadAt" AND m.id > COALESCE(p."lastReadMessageId", '')))
    GROUP BY p."conversationId"
  `);
  return { unreadCount: conversations.reduce((sum, row) => sum + row.unreadCount, 0), conversations };
}

export async function markChatRead(userId: string, conversationId: string, lastMessageId: string) {
  await assertChatMembership(userId, conversationId);
  const message = await prisma.chatMessage.findFirst({
    where: { id: lastMessageId, conversationId }, select: { id: true, createdAt: true },
  });
  if (!message) throw new ValidationError("Tin nhắn không thuộc cuộc hội thoại.");
  // Mark only the fetched snapshot; later arrivals remain unread. A delayed request cannot rewind this cursor.
  await prisma.$executeRaw(Prisma.sql`
    UPDATE chat_participants SET "lastReadAt" = ${message.createdAt}, "lastReadMessageId" = ${message.id}
    WHERE "userId" = ${userId} AND "conversationId" = ${conversationId}
      AND ("lastReadAt" IS NULL OR "lastReadAt" < ${message.createdAt}
        OR ("lastReadAt" = ${message.createdAt} AND COALESCE("lastReadMessageId", '') < ${message.id}))
  `);
  await prisma.$executeRaw(Prisma.sql`
    UPDATE notifications n SET "read" = true, "readAt" = NOW(), "updatedAt" = NOW()
    FROM chat_messages m, chat_participants p
    WHERE n."userId" = ${userId} AND n.type = 'CHAT_MESSAGE' AND n."entityType" = 'ChatMessage'
      AND n."entityId" = m.id AND n."read" = false
      AND m."conversationId" = ${conversationId} AND p."conversationId" = m."conversationId" AND p."userId" = n."userId"
      AND (m."createdAt" < p."lastReadAt" OR (m."createdAt" = p."lastReadAt" AND m.id <= p."lastReadMessageId"))
  `);
  return getChatUnreadState(userId);
}
