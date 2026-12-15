import { mobileOptions } from "@/lib/mobile-auth";
import { requireMobileAi, mobileAiError, mobileAiSuccess as mobileSuccess } from "@/modules/ai/mobile-http";
import { AiChatRequestSchema, AiConversationIdSchema } from "@/modules/ai/schema";
import { handleAiChat } from "@/modules/ai/chat-controller";
import { mobileAiAnswer } from "@/modules/ai/mobile-service";
export const runtime = "nodejs";
export const maxDuration = 300;
export function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request) {
  try {
    const { actor, access } = await requireMobileAi(request);
    const input = AiChatRequestSchema.omit({ uiContext: true }).extend({ conversationId: AiConversationIdSchema }).strict().parse(await request.json());
    const response = await handleAiChat(actor, input, { signal: request.signal, readOnly: true });
    return mobileSuccess(await mobileAiAnswer(response, access));
  } catch (error) { return mobileAiError(error); }
}
