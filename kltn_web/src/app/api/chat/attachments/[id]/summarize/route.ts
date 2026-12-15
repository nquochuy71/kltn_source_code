import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { ChatAttachmentIdSchema } from "@/modules/chat/validation";
import { ChatAttachmentSummaryRequestSchema, summarizeChatAttachment } from "@/modules/chat/attachment-summary";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();
    const id = ChatAttachmentIdSchema.safeParse((await params).id);
    if (!id.success) return chatValidationError(id.error);
    const parsed = ChatAttachmentSummaryRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return chatValidationError(parsed.error);
    const data = await summarizeChatAttachment(actor, id.data, parsed.data, { signal: request.signal });
    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return chatApiError(error, "Không thể tóm tắt tệp đính kèm."); }
}
