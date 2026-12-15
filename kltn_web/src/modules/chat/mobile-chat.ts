import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getMobileAuthUser, mobileError } from "@/lib/mobile-auth";
import { ChatConversationIdSchema, ChatMessagePageSchema } from "./validation";
import type { ChatConversationSummary, ChatMessageItem, ChatUserSummary } from "./types";
import { CHAT_ATTACHMENT_EXTENSIONS, CHAT_MESSAGE_MAX_LENGTH } from "./constants";
import { MAX_BATCH_TOTAL_BYTES, MAX_FILE_SIZE_BYTES, MAX_FILES_PER_BATCH } from "@/lib/storage/constants";

export const mobileChatUploadLimits = {
  maxFileSizeBytes: MAX_FILE_SIZE_BYTES, maxFiles: MAX_FILES_PER_BATCH,
  maxBatchTotalBytes: MAX_BATCH_TOTAL_BYTES, extensions: CHAT_ATTACHMENT_EXTENSIONS,
  messageMaxLength: CHAT_MESSAGE_MAX_LENGTH,
};

export const MobileChatConversationPageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const MobileChatClientMessageIdSchema = z.string().min(12).max(100).regex(/^[a-zA-Z0-9_-]+$/).optional();
export const MobileChatMessagePageSchema = ChatMessagePageSchema.extend({
  after: ChatConversationIdSchema.optional(),
}).refine(value => !(value.cursor && value.after), { message: "Chỉ sử dụng cursor hoặc after." });

// Web avatar/attachment URLs require cookies. Do not expose unusable URLs to a Bearer client.
export function mobileChatUser(user: ChatUserSummary) {
  return { id: user.id, name: user.name, email: user.email, employeeCode: user.employeeCode,
    department: user.department, position: user.position };
}
type MessageInput = Omit<ChatMessageItem, "createdAt" | "updatedAt" | "isMine"> & {
  createdAt: Date | string; updatedAt: Date | string;
};
export function mobileChatMessage(message: MessageInput, userId: string) {
  return {
    id: message.id, conversationId: message.conversationId, senderId: message.senderId,
    type: message.type, content: message.content,
    createdAt: new Date(message.createdAt).toISOString(), updatedAt: new Date(message.updatedAt).toISOString(),
    isMine: message.senderId === userId,
    sender: message.sender ? { id: message.sender.id, name: message.sender.name } : null,
    attachments: message.attachments.map(file => ({ id: file.id, originalName: file.originalName,
      contentType: file.contentType, size: file.size })),
  };
}
type ConversationInput = Omit<ChatConversationSummary, "lastMessageAt" | "createdAt" | "lastMessage"> & {
  lastMessageAt: Date | string | null; createdAt: Date | string; lastMessage?: MessageInput | null;
};
export function mobileChatConversation(conversation: ConversationInput, userId: string) {
  return { id: conversation.id, participant: conversation.participant ? mobileChatUser(conversation.participant) : null,
    lastMessage: conversation.lastMessage ? mobileChatMessage(conversation.lastMessage, userId) : null,
    lastMessageAt: conversation.lastMessageAt ? new Date(conversation.lastMessageAt).toISOString() : null,
    createdAt: new Date(conversation.createdAt).toISOString() };
}

export async function withMobileChat(request: Request, handler: (userId: string) => Promise<Response>) {
  let response: Response;
  try {
    const user = await getMobileAuthUser(request);
    response = user ? await handler(user.id) : mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
  } catch (error) {
    if (error instanceof z.ZodError) response = mobileError("INVALID_INPUT", error.issues[0]?.message ?? "Dữ liệu chat không hợp lệ.", 422);
    else if (error instanceof AppError) response = mobileError(error.code, error.userMessage, error.httpStatus);
    else response = mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý trò chuyện. Vui lòng thử lại.", 500);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
