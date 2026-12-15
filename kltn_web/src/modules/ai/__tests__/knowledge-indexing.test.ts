import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("../embedding", () => ({ generateRagEmbedding: vi.fn(), resolveActiveEmbeddingProvider: vi.fn(async () => "LOCAL") }));
vi.mock("../vector-store", async (original) => ({ ...await original<typeof import("../vector-store")>(), writeKnowledgeEmbeddingRecordVector: vi.fn() }));
import { upsertKnowledgeDocument } from "../knowledge-service";
import { generateRagEmbedding } from "../embedding";
import { buildReadyKnowledgeSql } from "../retrieval";

function fakeDatabase(statusMatches = true) {
  const tx = {
    aiKnowledgeDocument: { updateMany: vi.fn(async () => ({ count: statusMatches ? 1 : 0 })), update: vi.fn(async () => ({ id: "draft" })) },
    aiKnowledgeChunk: { findMany: vi.fn(async () => []), deleteMany: vi.fn(), upsert: vi.fn(async () => ({ id: "chunk" })) },
    aiKnowledgeEmbedding: { upsert: vi.fn(async () => ({ id: "embedding" })), deleteMany: vi.fn() },
  };
  const database = { ...tx, $transaction: vi.fn(async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx)) };
  // Backfill returns accepted index content, without any real DB mutation.
  tx.aiKnowledgeChunk.findMany.mockResolvedValue([{ id: "chunk", content: "Hướng dẫn hóa đơn" }] as never);
  return { tx, database: database as unknown as PrismaClient };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(generateRagEmbedding).mockResolvedValue({ embedding: new Array(768).fill(0), provider: "LOCAL", model: "local-hybrid-v2-768" });
});

describe("knowledge indexing isolation", () => {
  it("prepares all 150 PDF pages with page metadata without a provider call", async () => {
    const { database, tx } = fakeDatabase();
    const pages = Array.from({ length: 150 }, (_, index) => `[Trang ${index + 1}]\nĐiều ${index + 1}. ${"Nội dung nguyên văn. ".repeat(40)}`);
    expect(pages.join("\n").length).toBeGreaterThan(60_000);
    await upsertKnowledgeDocument({ id: "draft", title: "PDF dài",
      content: pages }, database,
    { requireStatus: "INDEXING", prepareOnly: true });
    expect(tx.aiKnowledgeChunk.upsert).toHaveBeenCalledTimes(150);
    expect(tx.aiKnowledgeChunk.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ create: expect.objectContaining({
      content: expect.stringContaining("[Trang 150]"), metadata: expect.objectContaining({ pageNumber: 150 }),
    }) }));
    expect(generateRagEmbedding).not.toHaveBeenCalled();
  });
  it("locks the INDEXING revision and never marks it published inside the indexing helper", async () => {
    const { database, tx } = fakeDatabase();
    await upsertKnowledgeDocument({ id: "draft", title: "Hướng dẫn", content: "Hướng dẫn hóa đơn" }, database,
      { requireStatus: "INDEXING", embeddingProviders: ["LOCAL"] });
    expect(tx.aiKnowledgeDocument.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "draft", status: "INDEXING" } }));
    expect(tx.aiKnowledgeDocument.update.mock.calls[0]).not.toContainEqual(expect.objectContaining({ data: expect.objectContaining({ status: "PUBLISHED" }) }));
    expect(generateRagEmbedding).toHaveBeenCalledWith("Hướng dẫn hóa đơn", expect.objectContaining({ provider: "LOCAL", purpose: "document" }));
  });
  it("rejects a retired revision before creating chunks or invoking an embedding provider", async () => {
    const { database, tx } = fakeDatabase(false);
    await expect(upsertKnowledgeDocument({ id: "draft", title: "Hướng dẫn", content: "Hướng dẫn hóa đơn" }, database,
      { requireStatus: "INDEXING", embeddingProviders: ["LOCAL"] })).rejects.toMatchObject({ code: "KNOWLEDGE_INDEX_CONFLICT" });
    expect(tx.aiKnowledgeChunk.upsert).not.toHaveBeenCalled();
    expect(generateRagEmbedding).not.toHaveBeenCalled();
  });
  it("propagates cancellation and never stores a late embedding", async () => {
    const { database, tx } = fakeDatabase();
    const controller = new AbortController();
    vi.mocked(generateRagEmbedding).mockImplementationOnce(async (_content, options) => {
      expect(options?.signal).toBe(controller.signal);
      controller.abort();
      return { embedding: new Array(768).fill(0), provider: "LOCAL", model: "local-hybrid-v2-768" };
    });
    await expect(upsertKnowledgeDocument({ id: "draft", title: "Hướng dẫn", content: "Hướng dẫn hóa đơn" }, database,
      { requireStatus: "INDEXING", embeddingProviders: ["LOCAL"], signal: controller.signal })).rejects.toMatchObject({ code: "AI_CANCELLED" });
    expect(tx.aiKnowledgeEmbedding.upsert).not.toHaveBeenCalled();
  });
  it("filters all retrieval sources to complete indexing without expiry", () => {
    const sql = buildReadyKnowledgeSql().text;
    expect(sql).toContain("PUBLISHED");
    expect(sql).not.toContain("effectiveFrom");
    expect(sql).not.toContain("effectiveTo");
    expect(sql).not.toContain("Asia/Ho_Chi_Minh");
  });
});
