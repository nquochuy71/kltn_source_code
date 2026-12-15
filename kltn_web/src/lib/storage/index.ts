import "server-only";
import { randomBytes } from "node:crypto";
import type {
  StorageDriverType,
  SaveFileOptions,
  SaveFileResult,
  PresignedDownloadOptions,
  PresignedUploadOptions,
  PresignedUploadResult,
} from "./types";
import {
  saveFileLocal,
  loadFileLocal,
  deleteFileLocal,
  fileExistsLocal,
  streamFileLocal,
} from "./local-driver";
import {
  saveFileS3,
  loadFileS3,
  deleteFileS3,
  fileExistsS3,
  streamFileS3,
  getPresignedDownloadUrlS3,
  getPresignedUploadUrlS3,
  _resetS3Client,
} from "./s3-driver";

export * from "./types";
export * from "./constants";
export { _resetS3Client };


/**
 * Kiểm tra xem cấu hình S3 đã đầy đủ chưa
 */
export function isS3Configured(): boolean {
  return Boolean(
    process.env.AWS_S3_BUCKET_NAME &&
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_SECRET_ACCESS_KEY
  );
}

/**
 * Xác định Storage Driver đang hoạt động
 * Ưu tiên:
 * 1. Giá trị biến STORAGE_DRIVER nếu được set cụ thể ('s3' hoặc 'local')
 * 2. Nếu không set nhưng có cấu hình AWS hợp lệ -> Tự động kích hoạt 's3'
 * 3. Mặc định dự phòng an toàn -> 'local'
 */
export function getActiveStorageDriver(): StorageDriverType {
  const forcedDriver = process.env.STORAGE_DRIVER?.toLowerCase();
  if (forcedDriver === "s3") return "s3";
  if (forcedDriver === "local") return "local";

  return isS3Configured() ? "s3" : "local";
}

/**
 * Sinh storageKey ngẫu nhiên, an toàn và chống trùng lặp
 */
export function generateStorageKey(originalName: string, folder?: string): string {
  const ext = originalName.includes(".")
    ? originalName.split(".").pop()?.toLowerCase() ?? "bin"
    : "bin";
  const safeExt = ext.replace(/[^a-z0-9]/gi, "");
  const randomHex = randomBytes(6).toString("hex");
  const filename = `${Date.now()}-${randomHex}.${safeExt || "bin"}`;

  if (folder) {
    const cleanFolder = folder.replace(/^\/+|\/+$/g, "");
    return `${cleanFolder}/${filename}`;
  }
  return filename;
}

/**
 * Lưu tệp tin vào hệ thống lưu trữ (S3 hoặc Local disk)
 * Đảm bảo 100% tương thích ngược với code cũ:
 * `const { storageKey } = await saveFile(buffer, originalName);`
 */
export async function saveFile(
  buffer: Buffer,
  originalName: string,
  options?: SaveFileOptions
): Promise<SaveFileResult> {
  const maxBytes = options?.maxBytes ?? Number(process.env.MAX_FILE_SIZE_MB || 10) * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw new Error(
      `Dung lượng tệp "${originalName}" (${(buffer.length / 1024 / 1024).toFixed(1)}MB) vượt quá giới hạn cho phép.`
    );
  }

  const driver = getActiveStorageDriver();

  const storageKey = generateStorageKey(originalName, options?.folder);

  if (driver === "s3") {
    await saveFileS3(buffer, storageKey, options);
  } else {
    await saveFileLocal(buffer, storageKey);
  }

  return {
    storageKey,
    driver,
    size: buffer.length,
    contentType: options?.contentType,
  };
}

/**
 * Tải tệp tin theo storageKey dưới dạng Buffer
 * Hỗ trợ cơ chế Fallback mượt mà: nếu đang cấu hình S3 mà không tìm thấy (ví dụ file cũ
 * được tạo khi còn dùng Local disk), hệ thống sẽ tự động tra cứu ở Local disk.
 */
export async function loadFile(storageKey: string, options?: { signal?: AbortSignal }): Promise<Buffer> {
  options?.signal?.throwIfAborted();
  const driver = getActiveStorageDriver();

  if (driver === "s3") {
    try {
      return await loadFileS3(storageKey, options);
    } catch (err: unknown) {
      // Cancellation is terminal, not a missing legacy file. Never start a
      // second disk download after the caller stopped the S3 request.
      options?.signal?.throwIfAborted();
      if (err instanceof Error && err.name === "AbortError") throw err;
      // Fallback: Nếu không thấy trên S3, kiểm tra xem có ở Local không (giúp chuyển đổi không gián đoạn)
      const existsInLocal = await fileExistsLocal(storageKey);
      options?.signal?.throwIfAborted();
      if (existsInLocal) {
        return loadFileLocal(storageKey, options);
      }
      throw err;
    }
  }

  return loadFileLocal(storageKey, options);
}

/**
 * Ghi đè tệp tin đã tồn tại với nội dung mới
 */
export async function overwriteFile(
  storageKey: string,
  buffer: Buffer,
  options?: SaveFileOptions
): Promise<void> {
  const driver = getActiveStorageDriver();

  if (driver === "s3") {
    await saveFileS3(buffer, storageKey, options);
  } else {
    await saveFileLocal(buffer, storageKey);
  }
}

/**
 * Xóa vĩnh viễn tệp tin khỏi hệ sinh thái lưu trữ
 */
export async function deleteFile(storageKey: string): Promise<void> {
  const driver = getActiveStorageDriver();

  if (driver === "s3") {
    await deleteFileS3(storageKey);
  } else {
    await deleteFileLocal(storageKey);
  }
}

/**
 * Kiểm tra sự tồn tại của tệp tin
 */
export async function fileExists(storageKey: string): Promise<boolean> {
  const driver = getActiveStorageDriver();

  if (driver === "s3") {
    const existsInS3 = await fileExistsS3(storageKey);
    if (existsInS3) return true;
    return fileExistsLocal(storageKey);
  }

  return fileExistsLocal(storageKey);
}

export async function streamFile(storageKey: string): Promise<ReadableStream<Uint8Array>> {
  const driver = getActiveStorageDriver();
  if (driver === "s3") {
    try { return await streamFileS3(storageKey); }
    catch (error) {
      if (await fileExistsLocal(storageKey)) return streamFileLocal(storageKey);
      throw error;
    }
  }
  return streamFileLocal(storageKey);
}

/**
 * Tạo URL có chữ ký (Presigned URL) để người dùng tải file trực tiếp từ S3
 * Giúp giảm tải băng thông cho server backend Next.js khi tải file dung lượng lớn.
 */
export async function getPresignedDownloadUrl(
  storageKey: string,
  options?: PresignedDownloadOptions
): Promise<string> {
  const driver = getActiveStorageDriver();

  if (driver === "s3") {
    return getPresignedDownloadUrlS3(storageKey, options);
  }

  throw new Error(
    "Presigned URL chỉ được hỗ trợ khi sử dụng S3 Storage Driver. Hãy cấu hình AWS S3 trong .env."
  );
}

/**
 * Tạo URL có chữ ký để Client (Trình duyệt/Mobile) upload trực tiếp lên S3
 * Giúp vượt qua giới hạn Request Body Payload (4.5MB trên Vercel / Cloudflare)
 */
export async function getPresignedUploadUrl(
  originalName: string,
  contentType: string,
  options?: PresignedUploadOptions
): Promise<PresignedUploadResult> {
  const driver = getActiveStorageDriver();

  if (driver === "s3") {
    const storageKey = generateStorageKey(originalName, options?.folder);
    const expiresInSeconds = options?.expiresInSeconds ?? 900;
    const uploadUrl = await getPresignedUploadUrlS3(storageKey, contentType, options);

    return {
      uploadUrl,
      storageKey,
      expiresInSeconds,
    };
  }

  throw new Error(
    "Presigned Upload URL chỉ được hỗ trợ khi sử dụng S3 Storage Driver. Hãy cấu hình AWS S3 trong .env."
  );
}

/**
 * Cổng giao tiếp tổng hợp (Storage Gateway Singleton)
 * Có thể import cổng này hoặc các hàm độc lập tùy phong cách code.
 */
export const fileStorage = {
  save: saveFile,
  load: loadFile,
  overwrite: overwriteFile,
  delete: deleteFile,
  exists: fileExists,
  stream: streamFile,
  getDownloadUrl: getPresignedDownloadUrl,
  getUploadUrl: getPresignedUploadUrl,
  getActiveDriver: getActiveStorageDriver,
  isS3Configured,
};
