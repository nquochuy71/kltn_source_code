import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { getEnabledAiChatProviders } from "@/modules/ai/settings";

export const runtime = "nodejs";

export async function GET() {
  try {
    const actor = await getActor();
    if (!actor) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để sử dụng Trợ lý AI." },
        { status: 401 },
      );
    }
    await buildAiAccessContext(actor);
    return NextResponse.json({ success: true, data: await getEnabledAiChatProviders() });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json(
        { success: false, message: error.userMessage },
        { status: error.httpStatus },
      );
    }
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách model AI." },
      { status: 500 },
    );
  }
}
