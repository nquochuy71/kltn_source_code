import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock "server-only" để Vitest có thể chạy trong môi trường test
vi.mock("server-only", () => ({}));

// Mock AWS S3 SDK
const mockSend = vi.fn();
const mockDestroy = vi.fn();
vi.mock("@aws-sdk/client-s3", () => {
  return {
    S3Client: class MockS3Client {
      send = mockSend;
      destroy = mockDestroy;
    },
    PutObjectCommand: class MockPutObjectCommand {
      constructor(public input: unknown) {}
    },
    GetObjectCommand: class MockGetObjectCommand {
      constructor(public input: unknown) {}
    },
    DeleteObjectCommand: class MockDeleteObjectCommand {
      constructor(public input: unknown) {}
    },
    HeadObjectCommand: class MockHeadObjectCommand {
      constructor(public input: unknown) {}
    },
  };
});

// Mock Presigner
vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: vi.fn().mockResolvedValue("https://s3.ap-southeast-1.amazonaws.com/test-bucket/signed-url"),
}));

import {
  isS3Configured,
  getActiveStorageDriver,
  generateStorageKey,
  saveFile,
  loadFile,
  overwriteFile,
  deleteFile,
  fileExists,
  getPresignedDownloadUrl,
  getPresignedUploadUrl,
  fileStorage,
  _resetS3Client,
} from "../index";

describe("Unified Storage Gateway", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    _resetS3Client();
  });

  afterEach(() => {
    process.env = originalEnv;
    _resetS3Client();
  });

  describe("1. Kiểm tra cấu hình và tự động nhận diện Driver", () => {
    it("nhận diện driver 'local' khi chưa có AWS credentials trong env", () => {
      delete process.env.STORAGE_DRIVER;
      delete process.env.AWS_S3_BUCKET_NAME;
      delete process.env.AWS_ACCESS_KEY_ID;
      delete process.env.AWS_SECRET_ACCESS_KEY;

      expect(isS3Configured()).toBe(false);
      expect(getActiveStorageDriver()).toBe("local");
    });

    it("tự động chuyển driver sang 's3' khi có đủ 3 biến môi trường AWS cốt lõi", () => {
      delete process.env.STORAGE_DRIVER;
      process.env.AWS_S3_BUCKET_NAME = "kltn-erp-storage";
      process.env.AWS_ACCESS_KEY_ID = "AKIA_MOCK_ACCESS_KEY";
      process.env.AWS_SECRET_ACCESS_KEY = "MOCK_SECRET_KEY";

      expect(isS3Configured()).toBe(true);
      expect(getActiveStorageDriver()).toBe("s3");
    });

    it("cho phép biến STORAGE_DRIVER ép buộc sử dụng 'local' dù env đã cấu hình S3", () => {
      process.env.STORAGE_DRIVER = "local";
      process.env.AWS_S3_BUCKET_NAME = "kltn-erp-storage";
      process.env.AWS_ACCESS_KEY_ID = "AKIA_MOCK_ACCESS_KEY";
      process.env.AWS_SECRET_ACCESS_KEY = "MOCK_SECRET_KEY";

      expect(isS3Configured()).toBe(true);
      expect(getActiveStorageDriver()).toBe("local");
    });
  });

  describe("2. Logic sinh storageKey (generateStorageKey)", () => {
    it("giữ nguyên phần mở rộng an toàn và sinh key ngẫu nhiên duy nhất", () => {
      const key1 = generateStorageKey("hop-dong-kinh-te.pdf");
      const key2 = generateStorageKey("hop-dong-kinh-te.pdf");

      expect(key1).toMatch(/\.pdf$/);
      expect(key1).not.toBe(key2);
    });

    it("hỗ trợ phân vùng thư mục ảo", () => {
      const key = generateStorageKey("avatar.png", "users/avatars");
      expect(key.startsWith("users/avatars/")).toBe(true);
      expect(key.endsWith(".png")).toBe(true);
    });

    it("xử lý an toàn khi file không có extension hoặc chứa ký tự đặc biệt", () => {
      const keyNoExt = generateStorageKey("unknown_file");
      expect(keyNoExt.endsWith(".bin")).toBe(true);

      const keyBadExt = generateStorageKey("bad.p%d#f");
      expect(keyBadExt.endsWith(".pdf")).toBe(true);
    });
  });

  describe("3. Hoạt động với Local Driver", () => {
    beforeEach(() => {
      process.env.STORAGE_DRIVER = "local";
      process.env.STORAGE_LOCAL_DIR = "./storage/test-cache";
    });

    it("lưu, đọc, kiểm tra tồn tại và xóa file cục bộ thành công", async () => {
      const buffer = Buffer.from("Nội dung tài liệu kiểm thử local");
      const fileName = "test-doc.txt";

      // 1. Lưu file
      const result = await saveFile(buffer, fileName, { folder: "tests" });
      expect(result.storageKey).toContain("tests/");
      expect(result.driver).toBe("local");
      expect(result.size).toBe(buffer.length);

      // 2. Kiểm tra tồn tại
      const exists = await fileExists(result.storageKey);
      expect(exists).toBe(true);

      // 3. Đọc file
      const loaded = await loadFile(result.storageKey);
      expect(loaded.toString()).toBe("Nội dung tài liệu kiểm thử local");

      // 4. Ghi đè file
      const newBuffer = Buffer.from("Nội dung mới sau khi ghi đè");
      await overwriteFile(result.storageKey, newBuffer);
      const loadedAfterOverwrite = await loadFile(result.storageKey);
      expect(loadedAfterOverwrite.toString()).toBe("Nội dung mới sau khi ghi đè");

      // 5. Xóa file
      await deleteFile(result.storageKey);
      const existsAfterDelete = await fileExists(result.storageKey);
      expect(existsAfterDelete).toBe(false);
    });

    it("ném lỗi khi cố sinh presigned URL trên local driver", async () => {
      await expect(getPresignedDownloadUrl("any-key.pdf")).rejects.toThrow(
        /Presigned URL chỉ được hỗ trợ khi sử dụng S3 Storage Driver/
      );
      await expect(getPresignedUploadUrl("test.png", "image/png")).rejects.toThrow(
        /Presigned Upload URL chỉ được hỗ trợ khi sử dụng S3 Storage Driver/
      );
    });
  });

  describe("4. Hoạt động với S3 Driver", () => {
    beforeEach(() => {
      process.env.STORAGE_DRIVER = "s3";
      process.env.AWS_S3_BUCKET_NAME = "kltn-test-bucket";
      process.env.AWS_ACCESS_KEY_ID = "AKIA_TEST_KEY";
      process.env.AWS_SECRET_ACCESS_KEY = "SECRET_KEY";
      process.env.AWS_REGION = "ap-southeast-1";
    });

    it("lưu file lên S3 thông qua PutObjectCommand", async () => {
      mockSend.mockResolvedValueOnce({});

      const buffer = Buffer.from("Dữ liệu hợp đồng điện tử");
      const result = await saveFile(buffer, "hop-dong.pdf", {
        contentType: "application/pdf",
        folder: "contracts",
      });

      expect(mockSend).toHaveBeenCalledTimes(1);
      expect(result.driver).toBe("s3");
      expect(result.storageKey.startsWith("contracts/")).toBe(true);
      expect(result.contentType).toBe("application/pdf");
    });

    it("tải file từ S3 và chuyển đổi Stream sang Buffer", async () => {
      const sampleText = "File tải về từ AWS S3 bucket";
      mockSend.mockResolvedValueOnce({
        Body: {
          transformToByteArray: vi.fn().mockResolvedValue(Buffer.from(sampleText)),
        },
      });

      const buffer = await loadFile("contracts/sample.pdf");
      expect(buffer.toString()).toBe(sampleText);
    });

    it("kiểm tra file tồn tại trên S3 qua HeadObjectCommand", async () => {
      mockSend.mockResolvedValueOnce({});
      const exists = await fileExists("contracts/sample.pdf");
      expect(exists).toBe(true);

      mockSend.mockRejectedValueOnce({ name: "NotFound" });
      const notFound = await fileExists("contracts/non-existent.pdf");
      expect(notFound).toBe(false);
    });

    it("xóa file trên S3 thông qua DeleteObjectCommand", async () => {
      mockSend.mockResolvedValueOnce({});
      await deleteFile("contracts/sample.pdf");
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it("sinh Presigned Download và Upload URL thành công", async () => {
      const downloadUrl = await getPresignedDownloadUrl("contracts/doc.pdf", {
        downloadFilename: "HopDongKinhTe.pdf",
      });
      expect(downloadUrl).toBe("https://s3.ap-southeast-1.amazonaws.com/test-bucket/signed-url");

      const uploadResult = await getPresignedUploadUrl("tailieu.pdf", "application/pdf");
      expect(uploadResult.uploadUrl).toBe("https://s3.ap-southeast-1.amazonaws.com/test-bucket/signed-url");
      expect(uploadResult.storageKey).toMatch(/\.pdf$/);
    });
  });

  describe("5. Cổng giao tiếp Singleton (fileStorage object)", () => {
    it("cung cấp đầy đủ các phương thức qua object fileStorage", () => {
      expect(typeof fileStorage.save).toBe("function");
      expect(typeof fileStorage.load).toBe("function");
      expect(typeof fileStorage.delete).toBe("function");
      expect(typeof fileStorage.exists).toBe("function");
      expect(typeof fileStorage.overwrite).toBe("function");
      expect(typeof fileStorage.getDownloadUrl).toBe("function");
      expect(typeof fileStorage.getUploadUrl).toBe("function");
      expect(typeof fileStorage.getActiveDriver).toBe("function");
      expect(typeof fileStorage.isS3Configured).toBe("function");
    });
  });
});
