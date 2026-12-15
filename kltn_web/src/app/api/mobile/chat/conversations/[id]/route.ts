import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { mobileChatConversation, mobileChatUploadLimits, withMobileChat } from "@/modules/chat/mobile-chat";
import { getChatConversation } from "@/modules/chat/service";
import { ChatConversationIdSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileChat(request, async userId => {
    const id = ChatConversationIdSchema.parse((await params).id);
    return mobileSuccess({ ...mobileChatConversation(await getChatConversation(userId, id), userId), uploadLimits: mobileChatUploadLimits });
  });
}
