import "server-only";

export type StorageDriverType = "local" | "s3";

export interface SaveFileOptions {
  /** Giới hạn riêng cho từng loại upload; không thay đổi giới hạn mặc định toàn hệ thống. */
  maxBytes?: number;
  /**
   * Định dạng MIME type của file (ví dụ: 'application/pdf', 'image/png')
   */
  contentType?: string;
  /**
   * Thư mục phân loại ảo trong storage (ví dụ: 'contracts', 'customers', 'tasks')
   */
  folder?: string;
  /**
   * Metadata bổ sung gắn kèm file trên S3
   */
  metadata?: Record<string, string>;
}

export interface SaveFileResult {
  storageKey: string;
  driver: StorageDriverType;
  size: number;
  contentType?: string;
}

export interface PresignedDownloadOptions {
  /**
   * Thời gian sống của link tải (tính bằng giây, mặc định 3600 = 1 giờ)
   */
  expiresInSeconds?: number;
  /**
   * Đổi tên file khi tải về (Content-Disposition: attachment; filename="...")
   */
  downloadFilename?: string;
}

export interface PresignedUploadOptions {
  /**
   * Thời gian sống của URL upload trực tiếp (tính bằng giây, mặc định 900 = 15 phút)
   */
  expiresInSeconds?: number;
  /**
   * Thư mục phân loại ảo
   */
  folder?: string;
  /**
   * Metadata gắn kèm
   */
  metadata?: Record<string, string>;
}

export interface PresignedUploadResult {
  uploadUrl: string;
  storageKey: string;
  expiresInSeconds: number;
}
