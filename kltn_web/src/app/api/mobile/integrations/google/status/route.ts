import { prisma } from "@/lib/db";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileChat } from "@/modules/chat/mobile-chat";
import { hasGoogleMeetScope } from "@/modules/google/scopes";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileChat(request, async userId => {
    const connection = await prisma.googleOAuthConnection.findUnique({ where: { userId }, select: { scope: true, googleEmail: true } });
    return mobileSuccess({ connected: hasGoogleMeetScope(connection?.scope), googleEmail: connection?.googleEmail ?? null });
  });
}
