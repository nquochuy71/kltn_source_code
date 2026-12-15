import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { listChatAttachments } from "@/modules/chat/service";
import { ChatConversationIdSchema, ChatAttachmentPageSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();
    const id = ChatConversationIdSchema.safeParse((await params).id);
    if (!id.success) return chatValidationError(id.error);
    const url = new URL(request.url);
    const page = ChatAttachmentPageSchema.safeParse({ cursor: url.searchParams.get("cursor") || undefined,
      limit: url.searchParams.get("limit") || undefined, senderId: url.searchParams.get("senderId") || undefined });
    if (!page.success) return chatValidationError(page.error);
    const data = await listChatAttachments(actor.userId, id.data, page.data);
    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return chatApiError(error, "Không thể tải tệp trong hội thoại.");
  }
}
