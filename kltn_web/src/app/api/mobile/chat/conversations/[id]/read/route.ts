import { z } from "zod";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileChat } from "@/modules/chat/mobile-chat";
import { markChatRead } from "@/modules/chat/read-state";
import { ChatConversationIdSchema } from "@/modules/chat/validation";

const ReadSchema = z.object({ lastMessageId: ChatConversationIdSchema });
export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileChat(request, async userId => {
    const id = ChatConversationIdSchema.parse((await params).id);
    const { lastMessageId } = ReadSchema.parse(await request.json().catch(() => null));
    return mobileSuccess(await markChatRead(userId, id, lastMessageId));
  });
}
