import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { mobileChatUser, withMobileChat } from "@/modules/chat/mobile-chat";
import { searchActiveChatEmployees } from "@/modules/chat/service";
import { ChatEmployeeSearchSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileChat(request, async userId => {
    const { q } = ChatEmployeeSearchSchema.parse({ q: new URL(request.url).searchParams.get("q") ?? "" });
    return mobileSuccess((await searchActiveChatEmployees(userId, q)).map(mobileChatUser));
  });
}
