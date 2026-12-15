import { describe, expect, it } from "vitest";
import {
  generateLocalEmbedding,
  normalizeEmbeddingTo768,
  RAG_EMBEDDING_DIMENSIONS,
} from "../embedding";
import {
  DatabaseKnowledgeRetriever,
  fuseHybridCandidates,
  rerankKnowledgeChunks,
  type DatabaseCandidate,
} from "../retrieval";
import type { AiAccessContext } from "../permissions";

function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (vecA.length === 0 || vecA.length !== vecB.length) return 0;
  const dotProduct = vecA.reduce((sum, value, index) => sum + value * (vecB[index] ?? 0), 0);
  const normA = Math.sqrt(vecA.reduce((sum, value) => sum + value * value, 0));
  const normB = Math.sqrt(vecB.reduce((sum, value) => sum + value * value, 0));
  return normA === 0 || normB === 0 ? 0 : dotProduct / (normA * normB);
}

describe("Vector Embedding & Cosine Similarity", () => {
  it("computes exact cosine similarity for identical, orthogonal, and zero vectors", () => {
    const vecA = [1, 0, 0];
    const vecB = [1, 0, 0];
    const vecC = [0, 1, 0];
    const vecZero = [0, 0, 0];

    expect(cosineSimilarity(vecA, vecB)).toBeCloseTo(1.0, 5);
    expect(cosineSimilarity(vecA, vecC)).toBeCloseTo(0.0, 5);
    expect(cosineSimilarity(vecA, vecZero)).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it("generates deterministic local embedding with expected dimensions and semantic correlation", () => {
    const textA = "Quy định kê khai thuế giá trị gia tăng GTGT theo quý";
    const textB = "Thời hạn nộp tờ khai thuế GTGT quý 1 quý 2";
    const textC = "Chính sách chấm công nghỉ phép nhân sự đi làm muộn";

    const embA = generateLocalEmbedding(textA);
    const embB = generateLocalEmbedding(textB);
    const embC = generateLocalEmbedding(textC);

    expect(embA.length).toBe(RAG_EMBEDDING_DIMENSIONS);
    expect(embB.length).toBe(RAG_EMBEDDING_DIMENSIONS);

    const similarityRelated = cosineSimilarity(embA, embB);
    const similarityUnrelated = cosineSimilarity(embA, embC);

    expect(similarityRelated).toBeGreaterThan(similarityUnrelated);
  });

  it("normalizes arbitrary embedding vectors to 768 dimensions using Matryoshka slicing and L2-norm", () => {
    // 1024-dim vector (như qwen3-embedding mặc định khi không truyền dimensions)
    const raw1024 = new Array<number>(1024).fill(0.5);
    const normalized = normalizeEmbeddingTo768(raw1024);
    expect(normalized.length).toBe(768);

    // Kiểm tra chuẩn L2 = 1.0
    const norm = Math.sqrt(normalized.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1.0, 5);

    // Zero-padding cho vector nhỏ hơn 768
    const raw256 = new Array<number>(256).fill(1.0);
    expect(() => normalizeEmbeddingTo768(raw256)).toThrow(/768/);
  });
});

describe("Hybrid PostgreSQL candidate fusion", () => {
  const candidate = (id: string, rankScore: number): DatabaseCandidate => ({
    id,
    documentId: `doc-${id}`,
    chunkIndex: 0,
    content: `Nội dung ${id}`,
    title: `Tài liệu ${id}`,
    sourceUrl: null,
    rankScore,
  });

  it("gộp trùng ứng viên và ưu tiên kết quả xuất hiện ở cả FTS lẫn vector", () => {
    const fused = fuseHybridCandidates(
      [candidate("both", 0.5), candidate("keyword", 0.4)],
      [candidate("both", 0.8), candidate("vector", 0.7)],
    );

    expect(fused.map((item) => item.id)).toEqual(["both", "vector", "keyword"]);
    expect(fused[0]?.score).toBeCloseTo(0.87, 5);
  });

  it("không nâng kết quả vector yếu nhất thành độ liên quan tuyệt đối", () => {
    const fused = fuseHybridCandidates([], [candidate("weak", 0.1)]);
    expect(fused[0]?.score).toBeCloseTo(0.065, 5);
  });
});

describe("Knowledge reranking", () => {
  it("giảm lặp cùng tài liệu để tăng đa dạng nguồn", () => {
    const ranked = rerankKnowledgeChunks([
      { id: "1", documentId: "a", chunkIndex: 0, content: "thuế gtgt kê khai tháng", score: 0.9, source: { title: "A1", kind: "knowledge" } },
      { id: "2", documentId: "a", chunkIndex: 1, content: "thuế gtgt kê khai tháng tiếp theo", score: 0.88, source: { title: "A2", kind: "knowledge" } },
      { id: "3", documentId: "b", chunkIndex: 0, content: "hồ sơ thuế gtgt doanh nghiệp", score: 0.82, source: { title: "B1", kind: "knowledge" } },
    ], 2);
    expect(ranked.map((item) => item.id)).toEqual(["1", "3"]);
  });
});

describe("DatabaseKnowledgeRetriever Hybrid Search", () => {
  const allowedAccess: AiAccessContext = {
    userId: "test-user-1",
    role: "ACCOUNTANT",
    permissions: new Set(["ai.chat", "crm.view", "tasks.view"]),
    allowedDomains: new Set(["system", "knowledge", "crm", "tasks"]),
  };

  const restrictedAccess: AiAccessContext = {
    userId: "test-user-2",
    role: "ACCOUNTANT",
    permissions: new Set([]),
    allowedDomains: new Set(["system"]), // Không có domain knowledge
  };

  it("returns empty array if user has no access to knowledge domain", async () => {
    const retriever = new DatabaseKnowledgeRetriever();
    const results = await retriever.search({
      query: "Thời hạn nộp tờ khai thuế GTGT",
      access: restrictedAccess,
      limit: 3,
    });

    expect(results).toEqual([]);
  });

  it("retrieves and ranks VAT knowledge chunk for GTGT query", async () => {
    const retriever = new DatabaseKnowledgeRetriever();
    const results = await retriever.search({
      query: "Hạn nộp tờ khai thuế GTGT theo quý là ngày nào?",
      access: allowedAccess,
      limit: 3,
    });

    expect(results.length).toBeGreaterThan(0);
    const topResult = results[0];
    expect(topResult?.source.kind).toBe("knowledge");
    expect(topResult?.source.title).toContain("GTGT");
    expect(topResult?.content).toContain("quý");
  });

  it("retrieves and ranks Personal Income Tax chunk for giảm trừ gia cảnh query", async () => {
    const retriever = new DatabaseKnowledgeRetriever();
    const results = await retriever.search({
      query: "Mức giảm trừ gia cảnh bản thân và người phụ thuộc thuế TNCN hiện nay",
      access: allowedAccess,
      limit: 3,
    });

    expect(results.length).toBeGreaterThan(0);
    const topResult = results[0];
    expect(topResult?.source.title).toContain("TNCN");
    expect(topResult?.content).toContain("11 triệu");
    expect(topResult?.content).toContain("4,4 triệu");
  });

  it("retrieves and ranks Corporate Income Tax chunk for tạm nộp 80% query", async () => {
    const retriever = new DatabaseKnowledgeRetriever();
    const results = await retriever.search({
      query: "Quy định tạm nộp 80% thuế thu nhập doanh nghiệp TNDN",
      access: allowedAccess,
      limit: 3,
    });

    expect(results.length).toBeGreaterThan(0);
    const topResult = results[0];
    expect(topResult?.source.title).toContain("TNDN");
    expect(topResult?.content).toContain("80%");
  });

  it("retrieves SOP onboarding document for customer intake query", async () => {
    const retriever = new DatabaseKnowledgeRetriever();
    const results = await retriever.search({
      query: "Quy trình tiếp nhận khách hàng mới cần thu thập chữ ký số token",
      access: allowedAccess,
      limit: 3,
    });

    expect(results.length).toBeGreaterThan(0);
    const topResult = results[0];
    expect(topResult?.source.title).toContain("SOP-CRM-01");
    expect(topResult?.content).toContain("chữ ký số");
  });

  it("cho phép người dùng AI tra cứu tài liệu dùng chung ngoài phạm vi ERP của mình", async () => {
    const retriever = new DatabaseKnowledgeRetriever();
    const results = await retriever.search({
      query: "SOP-CRM-01 tiếp nhận khách hàng chữ ký số token",
      access: {
        ...allowedAccess,
        permissions: new Set(["ai.chat", "tasks.view"]),
        allowedDomains: new Set(["system", "knowledge", "tasks"]),
      },
      limit: 5,
    });

    expect(results.some((item) => item.source.title.includes("SOP-CRM-01"))).toBe(true);
  });
});
