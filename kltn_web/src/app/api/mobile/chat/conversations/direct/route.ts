import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { mobileChatConversation, withMobileChat } from "@/modules/chat/mobile-chat";
import { getOrCreateDirectConversation } from "@/modules/chat/service";
import { CreateDirectConversationSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request) {
  return withMobileChat(request, async userId => {
    const { recipientId } = CreateDirectConversationSchema.parse(await request.json().catch(() => null));
    return mobileSuccess(mobileChatConversation(await getOrCreateDirectConversation(userId, recipientId), userId));
  });
}
