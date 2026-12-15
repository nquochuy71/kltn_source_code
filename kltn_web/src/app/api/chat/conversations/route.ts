import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized } from "@/modules/chat/http";
import { listChatConversations } from "@/modules/chat/service";

export const runtime = "nodejs";

export async function GET() {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();

    const data = await listChatConversations(actor.userId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return chatApiError(error, "Không thể tải danh sách hội thoại.");
  }
}
