import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { AppError, ValidationError } from "@/lib/errors";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { handleAiChat } from "@/modules/ai/chat-controller";
import { extractAiDocument } from "@/modules/ai/document-extraction";
import { AI_DOCUMENT_DEFAULT_MESSAGE, AI_DOCUMENT_MAX_BYTES } from "@/modules/ai/document-schema";
import { readAiDocumentForm } from "@/modules/ai/document-upload";
import { AiChatRequestSchema } from "@/modules/ai/schema";
import { streamAiChatResponse } from "@/modules/ai/chat-http";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, message: "Vui lòng đăng nhập để sử dụng Trợ lý AI." }, { status: 401 });
    // Live permission check before consuming a potentially expensive upload.
    await buildAiAccessContext(actor);
    const form = await readAiDocumentForm(request);
    const files = form.getAll("file");
    if (files.length !== 1 || !(files[0] instanceof File) || files[0].size > AI_DOCUMENT_MAX_BYTES) {
      throw new ValidationError("Chọn đúng một tệp, tối đa 10 MB, để tóm tắt.");
    }
    const file = files[0];
    const parsed = AiChatRequestSchema.safeParse({
      message: form.get("message") || AI_DOCUMENT_DEFAULT_MESSAGE,
      conversationId: form.get("conversationId") ?? undefined,
      provider: form.get("provider") ?? undefined,
    });
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
    if (parsed.data.message.startsWith("/")) throw new ValidationError("Gửi câu hỏi thường khi đính kèm tệp; không dùng lệnh / trong lượt đọc tệp.");
    return streamAiChatResponse((onProgress, signal) => handleAiChat(actor, parsed.data, {
      onProgress, signal,
      loadDocument: async (operationSignal) => extractAiDocument(Buffer.from(await file.arrayBuffer()), file.name,
        { signal: operationSignal, onStatus: (message) => onProgress({ type: "status", message }) }),
    }), request.signal);
  } catch (error) {
    return NextResponse.json({ success: false, message: error instanceof AppError ? error.userMessage : "Không thể tóm tắt tệp. Vui lòng thử lại." },
      { status: error instanceof AppError ? error.httpStatus : 500 });
  }
}
