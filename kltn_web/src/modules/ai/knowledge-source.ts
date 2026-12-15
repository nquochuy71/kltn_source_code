import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { getActiveStorageDriver } from "@/lib/storage";
import { saveFileLocal, loadFileLocal, deleteFileLocal } from "@/lib/storage/local-driver";
import { saveFileS3, loadFileS3, deleteFileS3 } from "@/lib/storage/s3-driver";
import { ValidationError } from "@/lib/errors";
import { KNOWLEDGE_MAX_BYTES } from "./knowledge-ingestion-schema";

export async function saveKnowledgeSource(buffer: Buffer) {
  if (!buffer.length || buffer.length > KNOWLEDGE_MAX_BYTES || !buffer.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
    throw new ValidationError("Chọn PDF hợp lệ, tối đa 50 MB.", { file: "Tệp PDF không hợp lệ." });
  }
  const storageKey = `ai/knowledge/${randomUUID()}.pdf`;
  const storageDriver = getActiveStorageDriver();
  if (storageDriver === "s3") await saveFileS3(buffer, storageKey, { contentType: "application/pdf" });
  else await saveFileLocal(buffer, storageKey);
  return { storageKey, storageDriver, sourceHash: createHash("sha256").update(buffer).digest("hex") };
}
export async function loadKnowledgeSource(source: { storageKey: string; storageDriver: string; sourceHash: string }, signal?: AbortSignal) {
  if (!/^ai\/knowledge\/[a-f0-9-]{36}\.pdf$/.test(source.storageKey)) throw new ValidationError("Đường dẫn bản gốc không hợp lệ.");
  const buffer = source.storageDriver === "s3" ? await loadFileS3(source.storageKey, { signal })
    : source.storageDriver === "local" ? await loadFileLocal(source.storageKey, { signal }) : null;
  if (!buffer || buffer.length > KNOWLEDGE_MAX_BYTES || createHash("sha256").update(buffer).digest("hex") !== source.sourceHash) {
    throw new ValidationError("Bản gốc không khớp tệp đã tiếp nhận. Không xử lý nội dung đã thay đổi.");
  }
  return buffer;
}
export async function deleteKnowledgeSource(source: { storageKey: string; storageDriver: string }) {
  if (!/^ai\/knowledge\/[a-f0-9-]{36}\.pdf$/.test(source.storageKey)) throw new ValidationError("Đường dẫn bản gốc không hợp lệ.");
  if (source.storageDriver === "s3") await deleteFileS3(source.storageKey);
  else if (source.storageDriver === "local") await deleteFileLocal(source.storageKey);
  else throw new ValidationError("Kho lưu bản gốc không hợp lệ.");
}
