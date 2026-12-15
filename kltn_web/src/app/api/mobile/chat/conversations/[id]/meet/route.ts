import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { mobileChatMessage, withMobileChat } from "@/modules/chat/mobile-chat";
import { createMeetInvitation } from "@/modules/chat/service";
import { ChatConversationIdSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileChat(request, async userId => {
    const id = ChatConversationIdSchema.parse((await params).id);
    return mobileSuccess(mobileChatMessage(await createMeetInvitation(userId, id), userId), "Đã tạo và gửi lời mời Google Meet", 201);
  });
}
