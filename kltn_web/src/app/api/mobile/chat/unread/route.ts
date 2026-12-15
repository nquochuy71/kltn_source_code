import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileChat } from "@/modules/chat/mobile-chat";
import { getChatUnreadState } from "@/modules/chat/read-state";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileChat(request, async userId => mobileSuccess(await getChatUnreadState(userId)));
}
