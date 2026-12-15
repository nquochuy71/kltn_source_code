import { z } from "zod";
import { MAX_FILE_SIZE_BYTES, MAX_FILES_PER_BATCH } from "@/lib/storage/constants";
import {
  CHAT_MESSAGE_MAX_LENGTH,
  CHAT_MESSAGE_PAGE_SIZE,
  CHAT_MEETING_MAX_RECIPIENTS,
  isAllowedChatAttachment,
} from "./constants";

export { CHAT_MESSAGE_MAX_LENGTH, CHAT_MESSAGE_PAGE_SIZE } from "./constants";

const EntityIdSchema = z.string().trim().min(1).max(191);

export const ChatEmployeeSearchSchema = z.object({
  q: z.string().trim().min(2, "Nhập ít nhất 2 ký tự để tìm nhân viên.").max(100),
});

export const CreateDirectConversationSchema = z.object({
  recipientId: EntityIdSchema,
});

export const CreateGroupMeetSchema = z.object({
  requestId: z.uuid(),
  recipientIds: z.array(EntityIdSchema)
    .min(1, "Hãy chọn ít nhất một người để mời.")
    .max(CHAT_MEETING_MAX_RECIPIENTS, `Chỉ có thể mời tối đa ${CHAT_MEETING_MAX_RECIPIENTS} người mỗi lần.`)
    .refine(ids => new Set(ids).size === ids.length, "Danh sách người tham gia có tài khoản trùng lặp."),
});

export type CreateGroupMeetInput = z.infer<typeof CreateGroupMeetSchema>;

export const ChatConversationIdSchema = EntityIdSchema;
export const ChatMessageIdSchema = EntityIdSchema;
export const ChatAttachmentIdSchema = EntityIdSchema;

export const ChatMessagePageSchema = z.object({
  cursor: EntityIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(CHAT_MESSAGE_PAGE_SIZE),
});

export const ChatAttachmentPageSchema = ChatMessagePageSchema.extend({
  senderId: EntityIdSchema.optional(),
});

export const SendChatMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Tin nhắn không được để trống.")
    .max(CHAT_MESSAGE_MAX_LENGTH, `Tin nhắn không được vượt quá ${CHAT_MESSAGE_MAX_LENGTH} ký tự.`),
});

export const ChatAttachmentFileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Tên tệp không hợp lệ.")
    .max(255, "Tên tệp không được vượt quá 255 ký tự.")
    .refine((value) => !/[\\/\0]/.test(value), "Tên tệp chứa ký tự không hợp lệ."),
  type: z.string().trim().max(191),
  size: z.number().int().positive("Tệp tải lên không có dữ liệu.").max(
    MAX_FILE_SIZE_BYTES,
    `Mỗi tệp không được vượt quá ${Math.round(MAX_FILE_SIZE_BYTES / 1024 / 1024)} MB.`,
  ),
}).superRefine((file, context) => {
  if (!isAllowedChatAttachment(file.name, file.type)) {
    context.addIssue({
      code: "custom",
      message: `Tệp "${file.name}" không thuộc định dạng được hỗ trợ.`,
      path: ["name"],
    });
  }
});

export const SendChatMessageWithAttachmentsSchema = z.object({
  content: z
    .string()
    .trim()
    .max(CHAT_MESSAGE_MAX_LENGTH, `Tin nhắn không được vượt quá ${CHAT_MESSAGE_MAX_LENGTH} ký tự.`),
  files: z.array(ChatAttachmentFileSchema).max(
    MAX_FILES_PER_BATCH,
    `Chỉ được gửi tối đa ${MAX_FILES_PER_BATCH} tệp trong một tin nhắn.`,
  ),
}).refine((value) => value.content.length > 0 || value.files.length > 0, {
  message: "Tin nhắn phải có nội dung hoặc tệp đính kèm.",
  path: ["content"],
});

export type ChatMessagePageInput = z.infer<typeof ChatMessagePageSchema>;
export type ChatAttachmentPageInput = z.infer<typeof ChatAttachmentPageSchema>;
