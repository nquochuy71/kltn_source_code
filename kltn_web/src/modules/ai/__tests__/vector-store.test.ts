import { describe, expect, it } from "vitest";
import { RAG_EMBEDDING_DIMENSIONS } from "../embedding";
import {
  buildKnowledgeSearchText,
  toPgVectorLiteral,
} from "../vector-store";

describe("RAG vector store", () => {
  it("chuẩn hóa tiêu đề và nội dung để FTS tìm được tiếng Việt không dấu", () => {
    expect(buildKnowledgeSearchText("Hóa đơn quá hạn", "Khách hàng chưa thanh toán"))
      .toContain("hoa don qua han khach hang chua thanh toan");
  });

  it("chỉ tạo pgvector literal đúng số chiều", () => {
    const embedding = new Array<number>(RAG_EMBEDDING_DIMENSIONS).fill(0);
    embedding[0] = 1;
    const literal = toPgVectorLiteral(embedding);

    expect(literal.startsWith("[1,0,0")).toBe(true);
    expect(literal.endsWith("]")).toBe(true);
    expect(() => toPgVectorLiteral([1, 2])).toThrow(/768/);
  });
});
