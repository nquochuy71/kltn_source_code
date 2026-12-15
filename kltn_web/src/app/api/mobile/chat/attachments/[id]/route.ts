import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { loadFile } from "@/lib/storage";
import { MAX_FILE_SIZE_BYTES } from "@/lib/storage/constants";
import { ValidationError } from "@/lib/errors";
import { withMobileChat } from "@/modules/chat/mobile-chat";
import { getChatAttachmentForDownload } from "@/modules/chat/service";
import { ChatAttachmentIdSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileChat(request, async userId => {
    const id = ChatAttachmentIdSchema.parse((await params).id);
    const attachment = await getChatAttachmentForDownload(userId, id);
    if (attachment.size > MAX_FILE_SIZE_BYTES) throw new ValidationError("Tệp vượt quá giới hạn tải xuống.");
    const buffer = await loadFile(attachment.storageKey, { signal: request.signal });
    if (buffer.length > MAX_FILE_SIZE_BYTES) throw new ValidationError("Tệp vượt quá giới hạn tải xuống.");
    return mobileSuccess({ name: attachment.originalName, contentType: attachment.contentType, base64: buffer.toString("base64") });
  });
}
