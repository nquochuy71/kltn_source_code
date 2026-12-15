import type { Prisma } from "@prisma/client";
export async function chatMessageAlreadyRead(tx: Prisma.TransactionClient, userId: string, messageId: string) {
  const message = await tx.chatMessage.findFirst({ where: { id: messageId }, select: { id: true, conversationId: true, createdAt: true } });
  if (!message) return true;
  const participant = await tx.chatParticipant.findUnique({ where: { conversationId_userId: { conversationId: message.conversationId, userId } }, select: { lastReadAt: true, lastReadMessageId: true } });
  return !participant || Boolean(participant.lastReadAt && (message.createdAt < participant.lastReadAt || (+message.createdAt === +participant.lastReadAt && message.id <= (participant.lastReadMessageId ?? ""))));
}
