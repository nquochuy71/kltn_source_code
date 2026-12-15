import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: vi.fn() } }));
vi.mock("../embedding", async (original) => ({ ...await original<typeof import("../embedding")>(), generateRagEmbedding: vi.fn() }));
import { prisma } from "@/lib/db";
import { generateRagEmbedding } from "../embedding";
import { DatabaseKnowledgeRetriever, type DatabaseCandidate } from "../retrieval";
import type { AiAccessContext } from "../permissions";

const access: AiAccessContext = { userId: "demo", role: "ACCOUNTANT", permissions: new Set(["ai.chat", "finance.view"]), allowedDomains: new Set(["system", "knowledge", "finance"]) };
const candidate = (id: string, rankScore = 1): DatabaseCandidate => ({ id, documentId: `doc-${id}`, chunkIndex: 0,
  content: `Hướng dẫn nghiệp vụ ${id}`, title: id, sourceUrl: null, rankScore });
const embedding = new Array<number>(768).fill(0);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(generateRagEmbedding).mockImplementation(async (_query, options) => ({ embedding, provider: options?.provider ?? "LOCAL", model: options?.provider === "LOCAL" ? "local-hybrid-v2-768" : "semantic-768" }));
});

describe("knowledge retrieval across indexing profiles", () => {
  it("finds locally indexed uploads when the Ollama embedding model is unavailable", async () => {
    vi.mocked(generateRagEmbedding).mockRejectedValueOnce(new Error("Embedding model not installed"));
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([]).mockResolvedValueOnce([candidate("uploaded-guide")]);
    const results = await new DatabaseKnowledgeRetriever().search({ query: "hướng dẫn lập hóa đơn", access, limit: 5, embeddingProvider: "OLLAMA" });
    expect(results.map((row) => row.id)).toEqual(["uploaded-guide"]);
    expect(generateRagEmbedding).toHaveBeenLastCalledWith("hướng dẫn lập hóa đơn", { purpose: "query", provider: "LOCAL" });
    const sql = vi.mocked(prisma.$queryRaw).mock.calls[1][0] as { text: string; values: unknown[] };
    expect(sql.values).toContain("LOCAL");
    expect(sql.text).toContain("PUBLISHED");
    expect(sql.text).not.toContain("effectiveFrom");
    expect(sql.text).not.toContain("requiredPermission");
  });
  it("never mixes vector spaces or double-counts a chunk available in cloud and local profiles", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([])
      .mockResolvedValueOnce([candidate("shared", 0.9)])
      .mockResolvedValueOnce([candidate("shared"), candidate("local-only")]);
    const results = await new DatabaseKnowledgeRetriever().search({ query: "quy trình mới", access, limit: 5, embeddingProvider: "OPENAI" });
    expect(results.map((row) => row.id)).toEqual(["shared", "local-only"]);
    expect(results[0].score).toBeCloseTo(0.9 * 0.65);
    const queries = vi.mocked(prisma.$queryRaw).mock.calls;
    expect((queries[1][0] as { values: unknown[] }).values).toContain("OPENAI");
    expect((queries[2][0] as { values: unknown[] }).values).toContain("LOCAL");
  });
  it("does not run the same LOCAL lane twice", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([]).mockResolvedValueOnce([candidate("local")]);
    await new DatabaseKnowledgeRetriever().search({ query: "hướng dẫn", access, limit: 5, embeddingProvider: "LOCAL" });
    expect(generateRagEmbedding).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });
  it("never queries any profile when the caller has no knowledge access", async () => {
    expect(await new DatabaseKnowledgeRetriever().search({ query: "hướng dẫn", access: { ...access, allowedDomains: new Set(["system"]) }, limit: 5 })).toEqual([]);
    expect(generateRagEmbedding).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it("keeps explicit document scope in FTS, selected embeddings and LOCAL fallback without document-specific access filters", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
    await new DatabaseKnowledgeRetriever().search({ query: "tình huống mới", access, limit: 5, embeddingProvider: "OPENAI", documentIds: ["pinned-doc"] });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
    for (const [query] of vi.mocked(prisma.$queryRaw).mock.calls) {
      const sql = query as { text: string; values: unknown[] };
      expect(sql.values).toContain("pinned-doc");
      expect(sql.text).toContain('d."id" IN');
      expect(sql.text).not.toContain("requiredPermission");
      expect(sql.text).toContain("PUBLISHED");
    }
  });
  it("never expands an explicitly empty document set into a global search", async () => {
    expect(await new DatabaseKnowledgeRetriever().search({ query: "bất kỳ", access, limit: 5, documentIds: [] })).toEqual([]);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it("returns stable document/chunk IDs and only page numbers present in stored metadata", async () => {
    const row = { ...candidate("clause"), metadata: { pageNumber: 8 } };
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([]).mockResolvedValueOnce([row]);
    const result = await new DatabaseKnowledgeRetriever().search({ query: "điều khoản", access, limit: 5, embeddingProvider: "LOCAL" });
    expect(result[0].source).toMatchObject({ documentId: row.documentId, chunkId: row.id, pageNumber: 8 });
  });
  it("does not pad relevant original PDF evidence with seed/reference summaries", async () => {
    const original = { ...candidate("original", 0.85), sourceFileName: "decree.pdf" };
    const seed = candidate("reference", 1);
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([]).mockResolvedValueOnce([seed, original]);
    const results = await new DatabaseKnowledgeRetriever().search({ query: "thời điểm hóa đơn", access, limit: 5, embeddingProvider: "LOCAL" });
    expect(results.map((row) => row.id)).toEqual(["original"]);
    expect(results[0].source.sourceType).toBe("uploaded");
  });
  it("preserves both evidence tiers for explicitly requested document comparisons", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([]).mockResolvedValueOnce([
      candidate("reference"), { ...candidate("original"), sourceFileName: "decree.pdf" },
    ]);
    const results = await new DatabaseKnowledgeRetriever().search({ query: "đối chiếu", access, limit: 5,
      embeddingProvider: "LOCAL", documentIds: ["doc-reference", "doc-original"] });
    expect(results).toHaveLength(2);
  });
});
