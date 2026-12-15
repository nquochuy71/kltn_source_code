import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/modules/dashboard/dashboard-service", () => ({ getDashboardForManagement: vi.fn() }));
vi.mock("../query-plan", () => ({ executeReadQueryPlan: vi.fn(), getQueryPlanDomain: vi.fn(() => "system") }));
vi.mock("../mutations", () => ({ prepareAiMutation: vi.fn() }));
vi.mock("../retrieval", () => ({ databaseKnowledgeRetriever: { search: vi.fn() } }));
vi.mock("../knowledge-context", () => ({ expandKnowledgeEvidence: vi.fn() }));
vi.mock("../embedding", () => ({ getEmbeddingProviderForChatProvider: vi.fn(() => "LOCAL") }));
vi.mock("../export-service", () => ({ createAiExport: vi.fn() }));

import { getEmbeddingProviderForChatProvider } from "../embedding";
import { expandKnowledgeEvidence } from "../knowledge-context";
import type { AiAccessContext } from "../permissions";
import { databaseKnowledgeRetriever, type KnowledgeChunk } from "../retrieval";
import { executeFunctionCall } from "../tools/executor";

const access: AiAccessContext = { userId: "synthetic-user", role: "ACCOUNTANT", permissions: new Set(["ai.chat"]),
  allowedDomains: new Set(["system", "knowledge", "finance", "contracts"]) };
const hit: KnowledgeChunk = { id: "retrieved-clause", content: "Đoạn truy xuất ban đầu.", score: 0.8,
  source: { title: "Tài liệu thử nghiệm", kind: "knowledge", documentId: "original", sourceType: "uploaded", reference: "doc-original" } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(databaseKnowledgeRetriever.search).mockResolvedValue([hit]);
  vi.mocked(expandKnowledgeEvidence).mockResolvedValue({ chunks: [hit], documents: [] });
});

describe("knowledge search executor preserves whole-KB discovery and live evidence boundaries", () => {
  it.each([
    "Hóa đơn điện tử đã phát hành sai mã số thuế thì xử lý thế nào?",
    "Khi nhận tiền trước cho hợp đồng dịch vụ kế toán cần lập hóa đơn lúc nào?",
    "Quy trình thuế và điều kiện hợp đồng nào áp dụng cho tình huống này?",
  ])("does not hard-filter accessible document topics from the query: %s", async (query) => {
    await executeFunctionCall("search_knowledge", { query }, access, "conversation", "GROQ");

    expect(databaseKnowledgeRetriever.search).toHaveBeenCalledOnce();
    const input = vi.mocked(databaseKnowledgeRetriever.search).mock.calls[0][0];
    expect(input).toEqual(expect.objectContaining({ query, access, limit: 5, embeddingProvider: "LOCAL" }));
    expect(input).not.toHaveProperty("domains");
    expect(input.documentIds).toBeUndefined();
    expect(getEmbeddingProviderForChatProvider).toHaveBeenCalledWith("GROQ");
  });

  it("preserves supplied document IDs for explicit restrictions or same-turn refinements", async () => {
    await executeFunctionCall("search_knowledge", { query: "  Điều kiện và ngoại lệ  ", documentIds: ["original", "other-original"] },
      access, "conversation", "OLLAMA");

    expect(databaseKnowledgeRetriever.search).toHaveBeenCalledWith({ query: "Điều kiện và ngoại lệ", access, limit: 5,
      documentIds: ["original", "other-original"], embeddingProvider: "LOCAL" });
    expect(getEmbeddingProviderForChatProvider).toHaveBeenCalledWith("OLLAMA");
  });

  it("denies callers without knowledge access before retrieval or evidence expansion", async () => {
    const denied: AiAccessContext = { ...access, allowedDomains: new Set(["system", "finance", "contracts"]) };

    const response = await executeFunctionCall("search_knowledge", { query: "tra cứu hóa đơn", documentIds: ["original"] },
      denied, "conversation", "GROQ");

    expect(response.domain).toBe("knowledge");
    expect(response.data).toEqual({ error: expect.any(String) });
    expect(databaseKnowledgeRetriever.search).not.toHaveBeenCalled();
    expect(expandKnowledgeEvidence).not.toHaveBeenCalled();
    expect(getEmbeddingProviderForChatProvider).not.toHaveBeenCalled();
  });

  it("returns freshly expanded evidence rather than the initial retrieval hit alone", async () => {
    const expanded: KnowledgeChunk & { contextOnly: boolean; precedingHeading: string } = {
      ...hit, content: "Điều khoản đã kiểm tra quyền và phần ngoại lệ liền kề.", contextOnly: false,
      precedingHeading: "Điều 8. Quy định thử nghiệm", source: { ...hit.source, chunkId: hit.id, pageNumber: 8 },
    };
    const documents = [{ documentId: "original", title: "Tài liệu thử nghiệm", sourceType: "uploaded" as const,
      header: "Định danh văn bản được tải lại từ dữ liệu hiện hành." }];
    vi.mocked(expandKnowledgeEvidence).mockResolvedValue({ chunks: [expanded], documents });

    const response = await executeFunctionCall("search_knowledge", { query: "tìm căn cứ xử lý" }, access, "conversation", "GROQ");

    expect(expandKnowledgeEvidence).toHaveBeenCalledWith([hit], access);
    expect(response).toEqual({ toolName: "search_knowledge", domain: "knowledge", data: { documents, results: [{
      ...expanded.source, content: expanded.content, relevanceScore: expanded.score,
      contextOnly: false, precedingHeading: expanded.precedingHeading,
    }] } });
  });

  it("does not accept caller-supplied topic filters outside the validated tool schema", async () => {
    const response = await executeFunctionCall("search_knowledge", { query: "quy định hóa đơn", domains: ["finance"] },
      access, "conversation", "GROQ");

    expect(response.data).toEqual({ error: expect.any(String) });
    expect(databaseKnowledgeRetriever.search).not.toHaveBeenCalled();
  });
});
