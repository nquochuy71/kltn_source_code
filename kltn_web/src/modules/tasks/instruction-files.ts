import { formatBytes, validateUploadBatch } from "@/lib/storage/constants";
import { isAllowedOfficeAttachment } from "@/lib/storage/office-attachments";

export const TASK_INSTRUCTION_FOLDER = "task-instructions";

// Leave room for the multipart payload under the Server Actions body limit.
export const TASK_INSTRUCTION_MAX_TOTAL_BYTES = 50 * 1024 * 1024;

export function validateTaskInstructionFiles(files: File[]): string | undefined {
  if (!files.length) return;
  const validation = validateUploadBatch(files);
  if (!validation.valid) return validation.error;
  if (files.reduce((total, file) => total + file.size, 0) > TASK_INSTRUCTION_MAX_TOTAL_BYTES) {
    return `Tổng dung lượng tệp tối đa ${formatBytes(TASK_INSTRUCTION_MAX_TOTAL_BYTES, 0)}.`;
  }
  const invalid = files.find(file => !isAllowedOfficeAttachment(file.name, file.type));
  if (invalid) return `Định dạng tệp “${invalid.name}” không được hỗ trợ.`;
}
