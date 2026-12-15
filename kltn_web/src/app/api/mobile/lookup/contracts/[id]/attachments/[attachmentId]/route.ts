import { z } from "zod";
import { mobileError, mobileOptions } from "@/lib/mobile-auth";
import { getLookupContractAttachment, withMobileLookup } from "@/modules/crm/mobile-lookup";
import { loadFile } from "@/lib/storage";
import { MAX_FILE_SIZE_BYTES } from "@/lib/storage/constants";
import { contractFile } from "../../../file-response";

export const OPTIONS = mobileOptions;
const schema = z.object({ id: z.string().min(1).max(128), attachmentId: z.string().min(1).max(128) });
export async function GET(request: Request, { params }: { params: Promise<{ id: string; attachmentId: string }> }) {
  return withMobileLookup(request, "contracts.view", async user => {
    const parsed = schema.safeParse(await params);
    if (!parsed.success) return mobileError("INVALID_INPUT", "Mã tệp không hợp lệ.", 400);
    const file = await getLookupContractAttachment(user, parsed.data.id, parsed.data.attachmentId);
    if (!file?.storageKey) return mobileError("NOT_FOUND", "Không tìm thấy tệp hợp đồng.", 404);
    if ((file.size ?? 0) > MAX_FILE_SIZE_BYTES) return mobileError("INVALID_INPUT", "Tệp vượt giới hạn tải xuống.", 413);
    const bytes = await loadFile(file.storageKey, { signal: request.signal });
    if (bytes.length > MAX_FILE_SIZE_BYTES) return mobileError("INVALID_INPUT", "Tệp vượt giới hạn tải xuống.", 413);
    return contractFile(bytes, file.originalName, file.contentType ?? "application/octet-stream");
  });
}
