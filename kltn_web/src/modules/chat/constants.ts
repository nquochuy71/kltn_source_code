export const CHAT_MESSAGE_MAX_LENGTH = 2_000;
export const CHAT_MESSAGE_PAGE_SIZE = 20;
export const CHAT_MEETING_MAX_RECIPIENTS = 50;

export function buildDirectConversationKey(firstUserId: string, secondUserId: string) {
  return [firstUserId, secondUserId].sort().join(":");
}

export {
  OFFICE_ATTACHMENT_EXTENSIONS as CHAT_ATTACHMENT_EXTENSIONS,
  OFFICE_ATTACHMENT_ACCEPT as CHAT_ATTACHMENT_ACCEPT,
  getOfficeAttachmentExtension as getChatAttachmentExtension,
  getOfficeAttachmentContentType as getChatAttachmentContentType,
  isAllowedOfficeAttachment as isAllowedChatAttachment,
} from "@/lib/storage/office-attachments";
