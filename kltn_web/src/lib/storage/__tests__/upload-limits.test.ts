import { describe, it, expect } from "vitest";
import {
  validateUploadBatch,
  formatBytes,
  MAX_FILES_PER_BATCH,
  MAX_FILE_SIZE_MB,
} from "../constants";


describe("Upload Limits & Batch Validation (KLTN Guard)", () => {
  it("formatBytes định dạng chính xác các mức dung lượng", () => {
    expect(formatBytes(0)).toBe("0 Bytes");
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(10 * 1024 * 1024)).toBe("10 MB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });

  it("từ chối khi danh sách tệp tin rỗng", () => {
    const res = validateUploadBatch([]);
    expect(res.valid).toBe(false);
    expect(res.error).toContain("ít nhất một tệp tin");
  });

  it("từ chối khi số lượng tệp vượt quá 5 tệp trong một lần đính kèm", () => {
    const files = Array.from({ length: 6 }, (_, i) => ({
      name: `file-${i + 1}.pdf`,
      size: 1024 * 100, // 100 KB
    }));

    const res = validateUploadBatch(files);
    expect(res.valid).toBe(false);
    expect(res.error).toContain(`tối đa ${MAX_FILES_PER_BATCH} tệp`);
    expect(res.error).toContain("6 tệp");
  });

  it("từ chối khi có tệp tin có dung lượng 0 bytes", () => {
    const files = [
      { name: "hop-dong.pdf", size: 1024 },
      { name: "empty.txt", size: 0 },
    ];

    const res = validateUploadBatch(files);
    expect(res.valid).toBe(false);
    expect(res.error).toContain("empty.txt");
    expect(res.error).toContain("không có dữ liệu");
  });

  it("từ chối khi có tệp tin vượt quá 10MB", () => {
    const files = [
      { name: "small.pdf", size: 2 * 1024 * 1024 },
      { name: "heavy-video.mp4", size: 10 * 1024 * 1024 + 1 }, // 10MB + 1 byte
    ];

    const res = validateUploadBatch(files);
    expect(res.valid).toBe(false);
    expect(res.error).toContain("heavy-video.mp4");
    expect(res.error).toContain(`${MAX_FILE_SIZE_MB}MB`);
  });

  it("chấp nhận danh sách tệp hợp lệ (1 đến 5 tệp, mỗi tệp <= 10MB)", () => {
    const files = [
      { name: "doc1.pdf", size: 1 * 1024 * 1024 },
      { name: "doc2.xlsx", size: 5 * 1024 * 1024 },
      { name: "doc3.png", size: 8 * 1024 * 1024 },
      { name: "doc4.docx", size: 500 * 1024 },
      { name: "doc5.pdf", size: 10 * 1024 * 1024 }, // Đúng 10MB
    ];

    expect(files.length).toBe(5);
    const res = validateUploadBatch(files);
    expect(res.valid).toBe(true);
    expect(res.error).toBeUndefined();
  });
});
