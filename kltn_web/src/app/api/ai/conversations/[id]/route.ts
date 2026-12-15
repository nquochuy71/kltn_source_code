import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { deleteAiConversation, getAiConversation } from "@/modules/ai/history";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { AiConversationIdSchema } from "@/modules/ai/schema";

export const runtime = "nodejs";

type ConversationRouteContext = { params: Promise<{ id: string }> };

async function requireConversationRequest(context: ConversationRouteContext) {
  const actor = await getActor();
  if (!actor) return null;

  const access = await buildAiAccessContext(actor);
  const params = await context.params;
  const parsedId = AiConversationIdSchema.safeParse(params.id);
  if (!parsedId.success) return { access, conversationId: null };
  return { access, conversationId: parsedId.data };
}

export async function GET(_request: Request, context: ConversationRouteContext) {
  try {
    const requestContext = await requireConversationRequest(context);
    if (!requestContext) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để xem lịch sử hội thoại." },
        { status: 401 },
      );
    }
    if (!requestContext.conversationId) {
      return NextResponse.json({ success: false, message: "Mã cuộc hội thoại không hợp lệ." }, { status: 422 });
    }

    const data = await getAiConversation(requestContext.access.userId, requestContext.conversationId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ success: false, message: error.userMessage }, { status: error.httpStatus });
    }
    return NextResponse.json(
      { success: false, message: "Không thể tải nội dung cuộc hội thoại." },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: Request, context: ConversationRouteContext) {
  try {
    const requestContext = await requireConversationRequest(context);
    if (!requestContext) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để xóa lịch sử hội thoại." },
        { status: 401 },
      );
    }
    if (!requestContext.conversationId) {
      return NextResponse.json({ success: false, message: "Mã cuộc hội thoại không hợp lệ." }, { status: 422 });
    }

    await deleteAiConversation(requestContext.access.userId, requestContext.conversationId);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ success: false, message: error.userMessage }, { status: error.httpStatus });
    }
    return NextResponse.json(
      { success: false, message: "Không thể xóa cuộc hội thoại." },
      { status: 500 },
    );
  }
}
