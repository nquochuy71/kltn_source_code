import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileChat } from "@/modules/chat/mobile-chat";
import { listChatAttachments } from "@/modules/chat/service";
import { ChatAttachmentPageSchema, ChatConversationIdSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileChat(request, async userId => {
    const id = ChatConversationIdSchema.parse((await params).id);
    const query = new URL(request.url).searchParams;
    const input = ChatAttachmentPageSchema.parse({ cursor: query.get("cursor") || undefined,
      senderId: query.get("senderId") || undefined, limit: query.get("limit") || undefined });
    const page = await listChatAttachments(userId, id, input);
    return mobileSuccess({ totalItems: page.totalItems, nextCursor: page.nextCursor, senders: page.senders,
      items: page.items.map(file => ({ id: file.id, originalName: file.originalName, contentType: file.contentType,
        size: file.size, messageId: file.messageId, createdAt: file.createdAt, sender: file.sender })) });
  });
}
