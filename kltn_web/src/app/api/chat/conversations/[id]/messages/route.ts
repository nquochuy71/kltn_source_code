import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import {
  listChatMessages,
  sendChatMessage,
  sendChatMessageWithAttachments,
} from "@/modules/chat/service";
import {
  ChatConversationIdSchema,
  ChatMessagePageSchema,
  SendChatMessageWithAttachmentsSchema,
  SendChatMessageSchema,
} from "@/modules/chat/validation";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

async function parseConversationId(context: RouteContext) {
  const { id } = await context.params;
  return ChatConversationIdSchema.safeParse(id);
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();

    const parsedId = await parseConversationId(context);
    if (!parsedId.success) return chatValidationError(parsedId.error);

    const url = new URL(request.url);
    const parsedPage = ChatMessagePageSchema.safeParse({
      cursor: url.searchParams.get("cursor") || undefined,
      limit: url.searchParams.get("limit") || undefined,
    });
    if (!parsedPage.success) return chatValidationError(parsedPage.error);

    const data = await listChatMessages(actor.userId, parsedId.data, parsedPage.data);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return chatApiError(error, "Không thể tải tin nhắn.");
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();

    const parsedId = await parseConversationId(context);
    if (!parsedId.success) return chatValidationError(parsedId.error);

    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const files = formData
        .getAll("files")
        .filter((value): value is File => value instanceof File && value.size > 0);
      const parsedBody = SendChatMessageWithAttachmentsSchema.safeParse({
        content: String(formData.get("content") ?? ""),
        files: files.map((file) => ({ name: file.name, type: file.type, size: file.size })),
      });
      if (!parsedBody.success) return chatValidationError(parsedBody.error);

      const uploadFiles = await Promise.all(files.map(async (file) => ({
        buffer: Buffer.from(await file.arrayBuffer()),
        name: file.name,
        contentType: file.type,
        size: file.size,
      })));
      const data = await sendChatMessageWithAttachments(
        actor.userId,
        parsedId.data,
        parsedBody.data.content,
        uploadFiles,
      );
      return NextResponse.json({ success: true, data }, { status: 201 });
    }

    const body = await request.json().catch(() => null);
    const parsedBody = SendChatMessageSchema.safeParse(body);
    if (!parsedBody.success) return chatValidationError(parsedBody.error);

    const data = await sendChatMessage(actor.userId, parsedId.data, parsedBody.data.content);
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    return chatApiError(error, "Không thể gửi tin nhắn.");
  }
}
