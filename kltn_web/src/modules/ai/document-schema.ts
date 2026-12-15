import { z } from "zod";

export const AI_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const AI_DOCUMENT_MAX_CHARACTERS = 60_000;
export const AI_DOCUMENT_ACCEPT = ".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.png,.jpg,.jpeg";
export const AI_DOCUMENT_DEFAULT_MESSAGE = "Tóm tắt nội dung chính và những điểm cần lưu ý trong tệp này.";

export const AiDocumentMetadataSchema = z.object({
  name: z.string().trim().min(1).max(255).refine((value) => !/[\\/\0\r\n]/.test(value), "Tên tệp không hợp lệ."),
  size: z.number().int().positive().max(AI_DOCUMENT_MAX_BYTES),
  format: z.enum(["pdf", "docx", "xlsx", "xls", "csv", "txt", "md", "png", "jpg", "jpeg"]),
  pages: z.number().int().positive().max(100).optional(),
  warnings: z.array(z.string().max(300)).max(10).default([]),
});

export const AiExtractedDocumentSchema = AiDocumentMetadataSchema.extend({
  text: z.string().trim().min(1).max(AI_DOCUMENT_MAX_CHARACTERS),
});

/** These snapshots are server-extracted and only loaded from an owned AI conversation. */
export const AiDocumentContextSchema = z.object({
  kind: z.literal("uploaded_document"),
  document: AiExtractedDocumentSchema,
});

export type AiDocumentMetadata = z.infer<typeof AiDocumentMetadataSchema>;
export type AiExtractedDocument = z.infer<typeof AiExtractedDocumentSchema>;

export function isAiDocumentSupported(name: string): boolean {
  const format = name.split(".").pop()?.toLowerCase();
  return Boolean(format && AiDocumentMetadataSchema.shape.format.safeParse(format).success);
}

export function readAiDocumentContext(value: unknown): AiExtractedDocument | null {
  const parsed = AiDocumentContextSchema.safeParse(value);
  return parsed.success ? parsed.data.document : null;
}

export function publicDocumentMetadata(document: AiExtractedDocument): AiDocumentMetadata {
  return AiDocumentMetadataSchema.parse(document);
}

/** Display only: never use browser metadata as extracted document context. */
export function selectedDocumentMetadata(file: { name: string; size: number }): AiDocumentMetadata {
  return AiDocumentMetadataSchema.parse({ name: file.name, size: file.size, format: file.name.split(".").pop()?.toLowerCase() });
}

export function readDocumentMetadata(value: unknown): AiDocumentMetadata[] {
  const context = readAiDocumentContext(value);
  if (context) return [publicDocumentMetadata(context)];
  const snapshot = z.object({ kind: z.literal("document_attachment"), document: AiDocumentMetadataSchema }).safeParse(value);
  return snapshot.success ? [snapshot.data.document] : [];
}
