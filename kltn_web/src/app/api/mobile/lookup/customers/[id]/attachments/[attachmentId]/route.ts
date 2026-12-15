import { z } from "zod";
import { mobileError, mobileOptions } from "@/lib/mobile-auth";
import { loadFile } from "@/lib/storage";
import { MAX_FILE_SIZE_BYTES } from "@/lib/storage/constants";
import { auditBestEffort } from "@/lib/audit";
import { getLookupCustomerAttachment, withMobileLookup } from "@/modules/crm/mobile-lookup";

const paramsSchema = z.object({ id: z.string().min(1).max(128), attachmentId: z.string().min(1).max(128) });
export const OPTIONS = mobileOptions;
export async function GET(request: Request, { params }: { params: Promise<{ id: string; attachmentId: string }> }) {
  return withMobileLookup(request, "crm.view", async actor => {
    const parsed = paramsSchema.safeParse(await params);
    if (!parsed.success) return mobileError("INVALID_INPUT", "Mã tài liệu không hợp lệ.", 400);
    const file = await getLookupCustomerAttachment(actor, parsed.data.id, parsed.data.attachmentId);
    if (!file?.storageKey) return mobileError("NOT_FOUND", "Không tìm thấy tài liệu trong phạm vi được xem.", 404);
    if ((file.size ?? 0) > MAX_FILE_SIZE_BYTES) return mobileError("INVALID_INPUT", "Tệp vượt giới hạn tải xuống.", 413);
    const bytes = await loadFile(file.storageKey, { signal: request.signal });
    if (bytes.length > MAX_FILE_SIZE_BYTES) return mobileError("INVALID_INPUT", "Tệp vượt giới hạn tải xuống.", 413);
    const name = file.originalName.replace(/[\r\n\\/"]/g, "_").toWellFormed();
    const headers = new Headers(mobileOptions().headers);
    headers.set("Content-Type", file.contentType && /^[\w.+-]+\/[\w.+-]+$/.test(file.contentType) ? file.contentType : "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g, "%27")}`);
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    await auditBestEffort({ userId: actor.id, action: "crm.attachment.download", entityType: "Attachment", entityId: file.id });
    return new Response(new Uint8Array(bytes), { headers });
  });
}
