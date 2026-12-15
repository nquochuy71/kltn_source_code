import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { createMeetInvitation } from "@/modules/chat/service";
import { ChatConversationIdSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();

    const { id } = await context.params;
    const parsedId = ChatConversationIdSchema.safeParse(id);
    if (!parsedId.success) return chatValidationError(parsedId.error);

    const data = await createMeetInvitation(actor.userId, parsedId.data);
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    return chatApiError(error, "Không thể tạo phòng Google Meet.");
  }
}
