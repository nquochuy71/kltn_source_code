import { getActor } from "@/lib/actor";
import { loadFile } from "@/lib/storage";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { getChatAttachmentForDownload } from "@/modules/chat/service";
import { ChatAttachmentIdSchema } from "@/modules/chat/validation";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();

    const parsedId = ChatAttachmentIdSchema.safeParse((await params).id);
    if (!parsedId.success) return chatValidationError(parsedId.error);

    const attachment = await getChatAttachmentForDownload(actor.userId, parsedId.data);
    const buffer = await loadFile(attachment.storageKey);
    const forceDownload = new URL(request.url).searchParams.get("download") === "1";
    const inline = !forceDownload && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/i.test(
      attachment.contentType,
    );

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": attachment.contentType,
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encodeURIComponent(attachment.originalName)}"`,
        "Content-Length": String(buffer.length),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return chatApiError(error, "Không thể tải tệp đính kèm.");
  }
}
