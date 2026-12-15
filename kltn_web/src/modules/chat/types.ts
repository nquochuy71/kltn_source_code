export type ChatUserSummary = {
  id: string;
  name: string;
  email: string;
  employeeCode: string | null;
  department: string | null;
  position: string | null;
  avatarUrl?: string;
};

export type ChatAttachmentItem = {
  id: string;
  originalName: string;
  contentType: string;
  size: number;
  url: string;
  downloadUrl: string;
};

export type ChatConversationAttachment = ChatAttachmentItem & {
  messageId: string;
  createdAt: string;
  sender: { id: string; name: string } | null;
};

export type ChatAttachmentPage = {
  items: ChatConversationAttachment[];
  nextCursor: string | null;
  totalItems: number;
  senders: { id: string; name: string }[];
};

export type ChatMessageItem = {
  id: string;
  conversationId: string;
  senderId: string | null;
  type: "TEXT" | "MEET_INVITE" | "SYSTEM";
  content: string;
  createdAt: string;
  updatedAt: string;
  sender: { id: string; name: string; avatarUrl?: string } | null;
  attachments: ChatAttachmentItem[];
  isMine: boolean;
};

export type ChatConversationSummary = {
  id: string;
  participant: ChatUserSummary | null;
  lastMessage: Omit<ChatMessageItem, "isMine"> | null;
  lastMessageAt: string | null;
  createdAt: string;
};

export type ChatMessagePage = {
  items: ChatMessageItem[];
  nextCursor: string | null;
};

export type GroupMeetInvitation = {
  inviteId: string;
  url: string;
  recipientCount: number;
};

export type ChatRealtimeEvent = {
  type: "message.created";
  message: ChatMessageItem;
};
