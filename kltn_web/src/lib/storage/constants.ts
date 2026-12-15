/**
 * ═══════════════════════════════════════════════════════════════════════════
 * KLTN ERP/CRM — CẤU HÌNH GIỚI HẠN LƯU TRỮ TỆP TIN (STORAGE LIMITS)
 * ═══════════════════════════════════════════════════════════════════════════
 * File cấu hình dùng chung cho cả Client Component (UI), Server Actions (BE)
 * và Storage Infrastructure.
 * TUYỆT ĐỐI KHÔNG đặt "server-only" trong file này để Client có thể import.
 * ═══════════════════════════════════════════════════════════════════════════
 */

// Giới hạn mặc định theo yêu cầu Khóa Luận Tốt Nghiệp
export const DEFAULT_MAX_FILE_SIZE_MB = 10;
export const DEFAULT_MAX_FILES_PER_BATCH = 5;

/**
 * Dung lượng tối đa của một file đơn lẻ (tính bằng MB)
 */
export const MAX_FILE_SIZE_MB = Number(
  process.env.NEXT_PUBLIC_MAX_FILE_SIZE_MB ||
  process.env.MAX_FILE_SIZE_MB ||
  DEFAULT_MAX_FILE_SIZE_MB
);

/**
 * Dung lượng tối đa của một file đơn lẻ (tính bằng Bytes: 10MB = 10,485,760 bytes)
 */
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

/**
 * Số lượng file tối đa được phép đính kèm trong một lần gửi (Batch upload)
 */
export const MAX_FILES_PER_BATCH = Number(
  process.env.NEXT_PUBLIC_MAX_FILES_PER_UPLOAD ||
  process.env.MAX_FILES_PER_BATCH ||
  DEFAULT_MAX_FILES_PER_BATCH
);

/**
 * Dung lượng tối đa tổng thể của một mẻ tải lên (Batch upload: 5 x 10MB = 50MB)
 */
export const MAX_BATCH_TOTAL_BYTES = MAX_FILE_SIZE_BYTES * MAX_FILES_PER_BATCH;

/**
 * Định dạng số bytes thành chuỗi dung lượng dễ đọc (vd: '10.0 MB', '512 KB')
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export interface FileValidationItem {
  name: string;
  size: number;
}

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Kiểm tra tính hợp lệ của danh sách tệp tin tải lên
 */
export function validateUploadBatch(files: FileValidationItem[]): FileValidationResult {
  if (!files || files.length === 0) {
    return {
      valid: false,
      error: "Vui lòng chọn ít nhất một tệp tin.",
    };
  }

  if (files.length > MAX_FILES_PER_BATCH) {
    return {
      valid: false,
      error: `Chỉ được tải lên tối đa ${MAX_FILES_PER_BATCH} tệp mỗi lần (bạn đã chọn ${files.length} tệp).`,
    };
  }

  for (const file of files) {
    if (file.size <= 0) {
      return {
        valid: false,
        error: `Tệp "${file.name}" không có dữ liệu (0 Bytes).`,
      };
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return {
        valid: false,
        error: `Tệp "${file.name}" (${formatBytes(file.size)}) vượt quá dung lượng tối đa cho phép (${MAX_FILE_SIZE_MB}MB).`,
      };
    }
  }

  const totalSize = files.reduce((acc, f) => acc + f.size, 0);
  if (totalSize > MAX_BATCH_TOTAL_BYTES) {
    return {
      valid: false,
      error: `Tổng dung lượng các tệp (${formatBytes(totalSize)}) vượt quá giới hạn một lần tải (${formatBytes(MAX_BATCH_TOTAL_BYTES)}).`,
    };
  }

  return { valid: true };
}
