import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { searchActiveChatEmployees } from "@/modules/chat/service";
import { ChatEmployeeSearchSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();

    const url = new URL(request.url);
    const parsed = ChatEmployeeSearchSchema.shape.q.optional().safeParse(url.searchParams.get("q") ?? undefined);
    if (!parsed.success) return chatValidationError(parsed.error);

    const data = await searchActiveChatEmployees(actor.userId, parsed.data ?? "");
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return chatApiError(error, "Không thể tìm nhân viên lúc này.");
  }
}
