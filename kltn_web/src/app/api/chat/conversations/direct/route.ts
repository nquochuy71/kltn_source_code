import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { getOrCreateDirectConversation } from "@/modules/chat/service";
import { CreateDirectConversationSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();

    const body = await request.json().catch(() => null);
    const parsed = CreateDirectConversationSchema.safeParse(body);
    if (!parsed.success) return chatValidationError(parsed.error);

    const data = await getOrCreateDirectConversation(actor.userId, parsed.data.recipientId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return chatApiError(error, "Không thể tạo cuộc hội thoại.");
  }
}
