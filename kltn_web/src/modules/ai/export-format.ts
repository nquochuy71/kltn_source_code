import { z } from "zod";

export const AiExportFormatSchema = z.enum(["xlsx", "pdf", "docx"]);
export type AiExportFormat = z.infer<typeof AiExportFormatSchema>;
export const AI_EXPORT_LABELS: Record<AiExportFormat, string> = { xlsx: "Excel", pdf: "PDF", docx: "Word" };
export const AI_EXPORT_CONTENT_TYPES: Record<AiExportFormat, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function requestedExportFormats(message: string): AiExportFormat[] {
  const formats: AiExportFormat[] = [];
  for (const match of message.toLowerCase().matchAll(/\b(excel|xlsx|pdf|word|docx)\b/g)) {
    const format = match[1] === "excel" ? "xlsx" : match[1] === "word" ? "docx" : match[1] as AiExportFormat;
    if (!formats.includes(format)) formats.push(format);
  }
  return formats;
}

export function isFormatOnlyExport(query: string): boolean {
  return !query || /^(?:excel|xlsx|pdf|word|docx)(?:(?:[\s,]+|\s+(?:và|va|and)\s+)(?:excel|xlsx|pdf|word|docx))*[.!]?$/iu.test(query);
}

export function exportSuccessMessage(formats: AiExportFormat[]): string {
  const labels = [...new Set(formats)].map(format => AI_EXPORT_LABELS[format]).join(", ");
  return `Đã tạo tệp ${labels}. Bạn có thể tải tệp ở bên dưới.`;
}
