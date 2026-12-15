import { mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { MobileChatClientMessageIdSchema, MobileChatMessagePageSchema, mobileChatMessage, withMobileChat } from "@/modules/chat/mobile-chat";
import { assertChatMembership, listChatMessages, sendChatMessage, sendChatMessageWithAttachments } from "@/modules/chat/service";
import { ChatConversationIdSchema, SendChatMessageSchema, SendChatMessageWithAttachmentsSchema } from "@/modules/chat/validation";
import { MAX_BATCH_TOTAL_BYTES } from "@/lib/storage/constants";
import { ValidationError } from "@/lib/errors";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, { params }: Context) {
  return withMobileChat(request, async userId => {
    const id = ChatConversationIdSchema.parse((await params).id);
    const query = new URL(request.url).searchParams;
    const input = MobileChatMessagePageSchema.parse({ cursor: query.get("cursor") ?? undefined,
      after: query.get("after") ?? undefined, limit: query.get("limit") ?? undefined });
    const result = await listChatMessages(userId, id, input);
    return mobileSuccess({ items: result.items.map(message => mobileChatMessage(message, userId)), nextCursor: result.nextCursor });
  });
}
export async function POST(request: Request, { params }: Context) {
  return withMobileChat(request, async userId => {
    const id = ChatConversationIdSchema.parse((await params).id);
    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      await assertChatMembership(userId, id);
      const length = Number(request.headers.get("content-length"));
      if (length > MAX_BATCH_TOTAL_BYTES + 1024 * 1024) return mobileError("PAYLOAD_TOO_LARGE", "Tổng dung lượng tệp vượt quá giới hạn.", 413);
      const form = await request.formData().catch(() => null);
      if (!form) throw new ValidationError("Dữ liệu tệp không hợp lệ.");
      const clientMessageId = MobileChatClientMessageIdSchema.parse(form.get("clientMessageId") ?? undefined);
      const rawFiles = form.getAll("files");
      if (rawFiles.some(file => !(file instanceof File))) throw new ValidationError("Tệp tải lên không hợp lệ.");
      const files = rawFiles as File[];
      const input = SendChatMessageWithAttachmentsSchema.parse({ content: form.get("content") ?? "",
        files: files.map(file => ({ name: file.name, type: file.type, size: file.size })) });
      const uploads = await Promise.all(files.map(async file => ({ name: file.name, size: file.size,
        contentType: file.type, buffer: Buffer.from(await file.arrayBuffer()) })));
      const message = await sendChatMessageWithAttachments(userId, id, input.content, uploads, clientMessageId);
      return mobileSuccess(mobileChatMessage(message, userId), "Đã gửi tin nhắn", 201);
    }
    const raw = await request.json().catch(() => null);
    const { content } = SendChatMessageSchema.parse(raw);
    const clientMessageId = MobileChatClientMessageIdSchema.parse(raw.clientMessageId);
    return mobileSuccess(mobileChatMessage(await sendChatMessage(userId, id, content, clientMessageId), userId), "Đã gửi tin nhắn", 201);
  });
}
