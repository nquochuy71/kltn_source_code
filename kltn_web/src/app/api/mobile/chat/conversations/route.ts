import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { MobileChatConversationPageSchema, mobileChatConversation, withMobileChat } from "@/modules/chat/mobile-chat";
import { listChatConversations } from "@/modules/chat/service";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileChat(request, async userId => {
    const query = new URL(request.url).searchParams;
    const { page, limit } = MobileChatConversationPageSchema.parse({ page: query.get("page") ?? undefined, limit: query.get("limit") ?? undefined });
    const rows = await listChatConversations(userId, { offset: (page - 1) * limit, limit: limit + 1 });
    return mobileSuccess({ items: rows.slice(0, limit).map(row => mobileChatConversation(row, userId)),
      nextPage: rows.length > limit ? page + 1 : null });
  });
}
