import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { listAiConversations } from "@/modules/ai/history";
import { buildAiAccessContext } from "@/modules/ai/permissions";

export const runtime = "nodejs";

export async function GET() {
  try {
    const actor = await getActor();
    if (!actor) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để xem lịch sử hội thoại." },
        { status: 401 },
      );
    }

    const access = await buildAiAccessContext(actor);
    const data = await listAiConversations(access.userId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ success: false, message: error.userMessage }, { status: error.httpStatus });
    }
    return NextResponse.json(
      { success: false, message: "Không thể tải lịch sử hội thoại." },
      { status: 500 },
    );
  }
}
