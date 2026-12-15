import { describe, expect, it } from "vitest";
import { chunkKnowledgeText } from "../chunking";

describe("chunkKnowledgeText", () => {
  it("chia tài liệu theo ranh giới tự nhiên và giữ overlap", () => {
    const text = Array.from({ length: 30 }, (_, index) => `Đoạn ${index + 1}. Nội dung hướng dẫn nghiệp vụ khách hàng.`).join("\n\n");
    const chunks = chunkKnowledgeText(text, { maxCharacters: 350, overlapCharacters: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.content.length <= 350)).toBe(true);
    expect(chunks[1]!.startOffset).toBeLessThan(chunks[0]!.endOffset);
  });

  it("bỏ qua tài liệu rỗng", () => {
    expect(chunkKnowledgeText("   \n\n ")).toEqual([]);
  });
});
