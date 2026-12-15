import "server-only";
import { ValidationError } from "@/lib/errors";
import { AiDocumentMetadataSchema, type AiExtractedDocument } from "./document-schema";
import { runAiDocumentWorker, type AiDocumentExtractionOptions } from "./document-worker";

export type { AiDocumentExtractionOptions } from "./document-worker";

/** Validate metadata in the request process; ALL binary parsing happens in a disposable child. */
export async function extractAiDocument(
  buffer: Buffer,
  originalName: string,
  options: AiDocumentExtractionOptions = {},
): Promise<AiExtractedDocument> {
  const parsed = AiDocumentMetadataSchema.safeParse({
    name: originalName, size: buffer.length, format: originalName.split(".").pop()?.toLowerCase(),
  });
  if (!parsed.success) {
    throw new ValidationError("Chọn PDF, DOCX, XLSX, XLS, CSV, TXT, MD, PNG hoặc JPEG; mỗi tệp tối đa 10 MB và tên tệp hợp lệ.");
  }
  return runAiDocumentWorker(buffer, parsed.data, options);
}
