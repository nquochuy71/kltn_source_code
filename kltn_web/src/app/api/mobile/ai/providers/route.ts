import { mobileOptions } from "@/lib/mobile-auth";
import { requireMobileAi, mobileAiError, mobileAiSuccess as mobileSuccess } from "@/modules/ai/mobile-http";
import { getEnabledAiChatProviders } from "@/modules/ai/settings";
export const runtime = "nodejs";
export function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  try { await requireMobileAi(request); return mobileSuccess(await getEnabledAiChatProviders()); }
  catch (error) { return mobileAiError(error); }
}
