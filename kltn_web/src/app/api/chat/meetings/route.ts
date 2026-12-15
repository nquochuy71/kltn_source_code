import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { createGroupMeetInvitation } from "@/modules/chat/service";
import { CreateGroupMeetSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();

    const parsed = CreateGroupMeetSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return chatValidationError(parsed.error);

    const data = await createGroupMeetInvitation(actor.userId, parsed.data);
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    return chatApiError(error, "Không thể tạo cuộc họp chung Google Meet.");
  }
}
