import { mobileOptions } from "@/lib/mobile-auth";
import { requireMobileAi, mobileAiError, mobileAiSuccess as mobileSuccess } from "@/modules/ai/mobile-http";
import { deleteAiConversation, getAiConversation } from "@/modules/ai/history";
import { mobileAiConversation } from "@/modules/ai/mobile-service";
import { AiConversationIdSchema } from "@/modules/ai/schema";
export const runtime = "nodejs";
export function OPTIONS() { return mobileOptions(); }
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { access } = await requireMobileAi(request);
    const id = AiConversationIdSchema.parse((await context.params).id);
    return mobileSuccess(await mobileAiConversation(await getAiConversation(access.userId, id), access));
  } catch (error) { return mobileAiError(error); }
}
export async function DELETE(request: Request, context: Context) {
  try {
    const { access } = await requireMobileAi(request);
    await deleteAiConversation(access.userId, AiConversationIdSchema.parse((await context.params).id));
    return mobileSuccess(null, "Đã xóa hội thoại.");
  } catch (error) { return mobileAiError(error); }
}
