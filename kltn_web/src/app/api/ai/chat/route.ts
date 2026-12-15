import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { AiChatRequestSchema } from "@/modules/ai/schema";
import { handleAiChat } from "@/modules/ai/chat-controller";
import { streamAiChatResponse } from "@/modules/ai/chat-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const actor = await getActor();
    if (!actor) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để sử dụng Trợ lý AI." },
        { status: 401 },
      );
    }

    const body: unknown = await request.json();
    const parsed = AiChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." },
        { status: 422 },
      );
    }

    return streamAiChatResponse((onProgress, signal) => handleAiChat(actor, parsed.data, {
      onProgress, signal,
    }), request.signal);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json(
        { success: false, message: error.userMessage },
        { status: error.httpStatus },
      );
    }

    return NextResponse.json(
      { success: false, message: "Trợ lý AI đang gặp lỗi. Vui lòng thử lại sau." },
      { status: 500 },
    );
  }
}
