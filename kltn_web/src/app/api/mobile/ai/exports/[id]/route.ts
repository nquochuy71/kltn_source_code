import { z } from "zod";
import { mobileOptions } from "@/lib/mobile-auth";
import { requireMobileAi, mobileAiError, mobileAiSuccess as mobileSuccess } from "@/modules/ai/mobile-http";
import { loadAiExportDownload } from "@/modules/ai/export-download";
export const runtime = "nodejs";
export function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { access } = await requireMobileAi(request);
    const id = z.string().trim().min(1).max(100).parse((await params).id);
    const file = await loadAiExportDownload(access, id);
    return mobileSuccess({ name: file.name, contentType: file.contentType, base64: file.buffer.toString("base64") });
  } catch (error) { return mobileAiError(error); }
}
