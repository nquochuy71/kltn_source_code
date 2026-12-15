import { mobileOptions } from "@/lib/mobile-auth";
import { requireMobileAi, mobileAiError, mobileAiSuccess as mobileSuccess } from "@/modules/ai/mobile-http";
import { listAiConversations, resolveAiConversation } from "@/modules/ai/history";
import { AiChatRequestSchema } from "@/modules/ai/schema";
export const runtime = "nodejs";
export function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  try { const { access } = await requireMobileAi(request); return mobileSuccess(await listAiConversations(access.userId)); }
  catch (error) { return mobileAiError(error); }
}
export async function POST(request: Request) {
  try {
    const { access } = await requireMobileAi(request);
    const input = AiChatRequestSchema.pick({ message: true }).strict().parse(await request.json());
    return mobileSuccess(await resolveAiConversation(access.userId, undefined, input.message), "Đã tạo hội thoại.", 201);
  } catch (error) { return mobileAiError(error); }
}
