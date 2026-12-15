import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: vi.fn(), aiConversation: { findFirst: vi.fn() } } }));
import { prisma } from "@/lib/db";
import { getRecentAiHistory, type AiHistoryMessage } from "../history";
import { knowledgeSources, refreshKnowledgeHistory, resolveKnowledgeTurnScope, buildKnowledgeTurnContext, buildKnowledgeEvidenceFrame, buildKnowledgeEvidenceMessage, expandKnowledgeEvidence } from "../knowledge-context";
import type { AiAccessContext } from "../permissions";
import type { RequestAnalysis } from "../request-analysis";

const access: AiAccessContext = { userId: "demo", role: "ACCOUNTANT", permissions: new Set(["ai.chat"]),
  allowedDomains: new Set(["system", "knowledge"]) };
const source = { title: "Văn bản mẫu (Mục 1)", kind: "knowledge" as const, reference: "https://example.test/document",
  documentId: "document-1", chunkId: "chunk-1", pageNumber: 4 };
const answer: AiHistoryMessage = { id: "answer-1", role: "assistant", content: "PRIVATE-OLD-ANSWER", domain: "knowledge", sources: [source] };
const liveDocument = { id: "document-1", title: "Văn bản mẫu", sourceUrl: source.reference };
beforeEach(() => vi.resetAllMocks());

describe("live provenance for knowledge follow-ups", () => {
  it("loads stored source identifiers with the owned recent history", async () => {
    vi.mocked(prisma.aiConversation.findFirst).mockResolvedValue({ messages: [{ ...answer, role: "ASSISTANT", groundedData: null }] } as never);
    const history = await getRecentAiHistory("demo", "conversation-1");
    expect(history[0].sources).toEqual([source]);
    expect(prisma.aiConversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "conversation-1", userId: "demo", deletedAt: null },
      select: { messages: expect.objectContaining({ select: expect.objectContaining({ sources: true }) }) },
    }));
  });
  it("revalidates IDs using index readiness only without loading old chunk text", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([liveDocument]);
    const history = await refreshKnowledgeHistory([answer], access);
    expect(history[0].sources).toEqual([{ title: liveDocument.title, kind: "knowledge", documentId: liveDocument.id, reference: source.reference, sourceType: "reference" }]);
    const sql = vi.mocked(prisma.$queryRaw).mock.calls[0][0] as { text: string; values: unknown[] };
    expect(sql.values).toContain(source.documentId);
    expect(sql.text).toContain("PUBLISHED");
    expect(sql.text).not.toContain("effectiveFrom");
    expect(sql.text).not.toContain("effectiveTo");
    expect(sql.text).not.toContain("requiredPermission");
    expect(sql.text).not.toContain("allowedRoles");
    expect(sql.text).not.toContain('c."content"');
  });
  it("omits the entire old answer when any document is revoked, expired, deleted or unpublished", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([liveDocument]);
    const mixed = { ...answer, sources: [source, { ...source, documentId: "revoked-document" }] };
    expect(await refreshKnowledgeHistory([mixed], access)).toEqual([]);
    expect(JSON.stringify(await refreshKnowledgeHistory([mixed], access))).not.toContain("PRIVATE-OLD-ANSWER");
  });
  it("does not use even CEO history when no current published source matches", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
    expect(await refreshKnowledgeHistory([answer], { ...access, role: "CEO" })).toEqual([]);
  });
  it("never queries sources when knowledge access is revoked", async () => {
    expect(await refreshKnowledgeHistory([answer], { ...access, allowedDomains: new Set(["system"]) })).toEqual([]);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it("recovers legacy source URLs only when both URL and document title match uniquely", async () => {
    const legacy = { ...answer, sources: [{ title: source.title, kind: source.kind, reference: source.reference }] };
    vi.mocked(prisma.$queryRaw).mockResolvedValue([liveDocument, { id: "different", title: "Tài liệu khác", sourceUrl: source.reference }]);
    expect((await refreshKnowledgeHistory([legacy], access))[0].sources?.[0].documentId).toBe("document-1");
    vi.mocked(prisma.$queryRaw).mockResolvedValue([liveDocument, { ...liveDocument, id: "duplicate" }]);
    expect(await refreshKnowledgeHistory([legacy], access)).toEqual([]);
  });
  it("recovers legacy doc-ID references but never treats attachment or navigation citations as RAG documents", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([liveDocument]);
    const legacy = { ...answer, sources: [{ title: source.title, kind: source.kind, reference: "doc-document-1" }] };
    expect((await refreshKnowledgeHistory([legacy], access))[0].sources?.[0].documentId).toBe("document-1");
    const files = { ...answer, sources: [{ ...source, reference: "uploaded_document" }, { ...source, reference: "user-guide:contract_create" }] };
    expect(knowledgeSources(files)).toEqual([]);
    expect(await refreshKnowledgeHistory([files], access)).toEqual([files]);
    expect(knowledgeSources({ ...answer, role: "user" })).toEqual([]);
  });
});

describe("current question and source identity are separate from old answers", () => {
  const analysis: RequestAnalysis = { scope: "in_scope", intent: "knowledge", domains: ["knowledge"], resource: null,
    resolvedQuery: "Câu hỏi mới", referenceMessageId: "mixed-answer", guideId: null, clarification: null };
  const uploaded = { ...source, documentId: "pdf", title: "Văn bản gốc", sourceType: "uploaded" as const };
  const reference = { ...source, documentId: "seed", title: "Bản tham khảo", sourceType: "reference" as const };
  const mixed: AiHistoryMessage = { ...answer, id: "mixed-answer", sources: [reference, uploaded] };
  it("keeps original metadata from a legacy answer as a hint, not an exclusive search scope", () => {
    expect(resolveKnowledgeTurnScope(analysis, [mixed])).toEqual({ sources: [uploaded] });
  });
  it.each([undefined, null, "all"] as const)("does not turn contextual source IDs into a restriction when scope is %s", (knowledgeScopeMode) => {
    const scope = resolveKnowledgeTurnScope({ ...analysis, knowledgeScopeMode, knowledgeDocumentIds: ["pdf"] }, [mixed]);
    expect(scope.sources).toEqual([uploaded]);
    expect(scope).not.toHaveProperty("documentIds");
    expect(scope.clarification).toBeUndefined();
  });
  it("prefers original hints without forcing all searches into those documents", () => {
    const scope = resolveKnowledgeTurnScope({ ...analysis, knowledgeDocumentIds: ["pdf", "seed"], knowledgeSourceMode: "primary" }, [mixed]);
    expect(scope).toEqual({ sources: [uploaded] });
  });
  it("searches the whole permitted KB when the model copies three old reference IDs for a primary-source question", () => {
    const references = [reference, { ...reference, documentId: "seed-2", title: "Bản tham khảo thứ hai" },
      { ...reference, documentId: "seed-3", title: "Bản tham khảo thứ ba" }];
    const scope = resolveKnowledgeTurnScope({ ...analysis, knowledgeDocumentIds: references.map((item) => item.documentId),
      knowledgeSourceMode: "primary" }, [{ ...mixed, sources: references }]);
    expect(scope).toEqual({ sources: [] });
  });
  it("does not block retrieval when the referenced answer contains only a summary and the question needs originals", () => {
    expect(resolveKnowledgeTurnScope({ ...analysis, knowledgeSourceMode: "primary" }, [{ ...mixed, sources: [reference] }]))
      .toEqual({ sources: [] });
  });
  it("keeps multiple original hints without asking users to select a document before searching", () => {
    const originals = [uploaded, { ...uploaded, documentId: "other-pdf", title: "Văn bản khác" }];
    expect(resolveKnowledgeTurnScope(analysis, [{ ...mixed, sources: originals }])).toEqual({ sources: originals });
  });
  it("ignores unknown contextual IDs instead of asking the user to select a source", () => {
    const scope = resolveKnowledgeTurnScope({ ...analysis, knowledgeDocumentIds: ["foreign"] }, [mixed]);
    expect(scope.clarification).toBeUndefined();
    expect(scope).not.toHaveProperty("documentIds");
    expect(scope.sources.every((item) => item.documentId !== "foreign")).toBe(true);
  });
  it("respects explicit document restrictions, including intentional cross-document comparisons", () => {
    expect(resolveKnowledgeTurnScope({ ...analysis, knowledgeScopeMode: "explicit", knowledgeDocumentIds: ["pdf"] }, [mixed]))
      .toEqual({ sources: [uploaded], documentIds: ["pdf"] });
    const comparison = resolveKnowledgeTurnScope({ ...analysis, knowledgeScopeMode: "explicit", knowledgeSourceMode: "comparison",
      knowledgeDocumentIds: ["pdf", "seed"] }, [mixed]);
    expect(comparison.sources).toHaveLength(2);
    expect(comparison.sources).toEqual(expect.arrayContaining([reference, uploaded]));
    expect(comparison.documentIds).toHaveLength(2);
    expect(comparison.documentIds).toEqual(expect.arrayContaining(["pdf", "seed"]));
    expect(comparison.clarification).toBeUndefined();
  });
  it("does not replace an explicitly selected reference with a different original document", () => {
    expect(resolveKnowledgeTurnScope({ ...analysis, knowledgeScopeMode: "explicit", knowledgeSourceMode: "primary",
      knowledgeDocumentIds: ["seed"] }, [mixed]))
      .toEqual({ sources: [reference], documentIds: ["seed"] });
  });
  it("supports explicit restrictions resolved from the referenced answer when document IDs are omitted", () => {
    expect(resolveKnowledgeTurnScope({ ...analysis, knowledgeScopeMode: "explicit" }, [{ ...mixed, sources: [uploaded] }]))
      .toEqual({ sources: [uploaded], documentIds: ["pdf"] });
  });
  it("never converts an unknown or partly revoked explicit selection into an unscoped search", () => {
    for (const knowledgeDocumentIds of [["foreign"], ["pdf", "foreign"]]) {
      const scope = resolveKnowledgeTurnScope({ ...analysis, knowledgeScopeMode: "explicit", knowledgeDocumentIds }, [mixed]);
      expect(scope.sources).toEqual([]);
      expect(scope.clarification).toBeTruthy();
    }
  });
  it("fails closed when an explicitly restricted source was removed from refreshed history", () => {
    const scope = resolveKnowledgeTurnScope({ ...analysis, knowledgeScopeMode: "explicit", knowledgeDocumentIds: ["pdf"] }, []);
    expect(scope.sources).toEqual([]);
    expect(scope.clarification).toBeTruthy();
  });
  it("does not silently broaden an explicit request with no resolved source", () => {
    const scope = resolveKnowledgeTurnScope({ ...analysis, knowledgeScopeMode: "explicit", knowledgeDocumentIds: [], referenceMessageId: null }, [mixed]);
    expect(scope.sources).toEqual([]);
    expect(scope.clarification).toBeTruthy();
  });
  it("does not carry a previous source when the question is independent", () => {
    expect(resolveKnowledgeTurnScope({ ...analysis, referenceMessageId: null }, [mixed])).toEqual({ sources: [] });
  });
  it("builds only reference metadata and the current question context, never copies the old answer", () => {
    const context = buildKnowledgeTurnContext("Thời điểm lập hóa đơn khi thu tiền trước?", "Thời điểm lập hóa đơn dịch vụ trong văn bản gốc", [uploaded]);
    expect(context).not.toContain(answer.content);
    expect(context).toContain("chỉ bổ sung đối tượng còn thiếu");
    expect(context).toContain("pdf");
  });
});

describe("fresh legal heading and contiguous evidence", () => {
  it("loads neighboring chunks and the actual document header with shared access", async () => {
    const document = { documentId: "pdf", title: "Văn bản gốc", sourceFileName: "decree.pdf", sourceUrl: null };
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { ...document, id: "header", chunkIndex: 0, content: "Số hiệu văn bản gốc", metadata: { pageNumber: 1 } },
      { ...document, id: "before", chunkIndex: 8, content: "Điều mở đầu của phần đang đọc", metadata: { pageNumber: 4 } },
      { ...document, id: "hit", chunkIndex: 9, content: "Nội dung điều khoản được tìm", metadata: { pageNumber: 4 } },
      { ...document, id: "after", chunkIndex: 10, content: "Ngoại lệ tiếp theo", metadata: { pageNumber: 5 } },
    ]);
    const result = await expandKnowledgeEvidence([{ id: "hit", content: "Old snapshot", source: { title: "Văn bản", kind: "knowledge", documentId: "pdf", sourceType: "uploaded" } }], access);
    expect(result.documents[0].header).toBe("Số hiệu văn bản gốc");
    expect(result.chunks.map((chunk) => chunk.id)).toEqual(["before", "hit", "after"]);
    expect(result.chunks[2].source.pageNumber).toBe(5);
    expect(JSON.stringify(result)).not.toContain("Old snapshot");
    const sql = vi.mocked(prisma.$queryRaw).mock.calls[0][0] as { text: string; values: unknown[] };
    expect(sql.text).not.toContain("requiredPermission");
    expect(sql.text).toContain("PUBLISHED");
    expect(sql.values).toContain("hit");
  });
  it("never replays stale primary evidence if the source disappears during retrieval", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
    const result = await expandKnowledgeEvidence([{ id: "hit", content: "Stale", source: { title: "Văn bản", kind: "knowledge", sourceType: "uploaded" } }], access);
    expect(result.chunks).toEqual([]);
  });
  it("keeps a later, higher-ranked clause ahead of early-page keyword matches with its heading and exception", async () => {
    const document = { documentId: "pdf", title: "Văn bản gốc", sourceFileName: "decree.pdf", sourceUrl: null };
    vi.mocked(prisma.$queryRaw).mockResolvedValue([0, 1, 2, 8, 9, 10].map((chunkIndex) => ({ ...document,
      id: `c-${chunkIndex}`, chunkIndex, content: `Đoạn ${chunkIndex}`, metadata: { pageNumber: chunkIndex + 1 } })));
    const result = await expandKnowledgeEvidence([9, 1].map((index) => ({ id: `c-${index}`, content: "snapshot",
      source: { title: "Văn bản", kind: "knowledge" as const, documentId: "pdf", sourceType: "uploaded" as const } })), access);
    expect(result.chunks.map((chunk) => chunk.id)).toEqual(["c-8", "c-9", "c-10", "c-0", "c-1", "c-2"]);
    expect(result.documents[0].header).toBe("Đoạn 0");
  });
  it("carries the actual preceding article heading without promoting a numbered paragraph to an article", async () => {
    const document = { documentId: "pdf", title: "Văn bản gốc", sourceFileName: "decree.pdf", sourceUrl: null };
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ ...document, id: "hit", chunkIndex: 9,
      content: "8. Một khoản trong Điều đang đọc", metadata: { pageNumber: 4 },
      precedingContent: "Điều 2. Phạm vi\nNội dung cũ\nĐiều 3. Giải thích từ ngữ\n7. Khoản trước" }]);
    const result = await expandKnowledgeEvidence([{ id: "hit", content: "snapshot",
      source: { title: "Văn bản", kind: "knowledge", documentId: "pdf", sourceType: "uploaded" } }], access);
    expect(result.chunks[0]).toMatchObject({ precedingHeading: "Điều 3. Giải thích từ ngữ", content: "8. Một khoản trong Điều đang đọc" });
    expect(JSON.stringify(result)).not.toContain("Điều 8.");
  });
});

describe("bounded fresh synthesis context", () => {
  const question = "Thời điểm lập hóa đơn khi nhận tiền trước?";
  const header = { documentId: "pdf", header: "Số hiệu văn bản gốc" };
  it("shares the same whole-chunk evidence selection with native function responses", () => {
    const responses = [{ documents: [header], results: [{ chunkId: "clause", content: "Quy định và ngoại lệ." }] }];
    const frame = buildKnowledgeEvidenceFrame(responses);
    expect(frame).toEqual({ documents: [header], results: responses[0].results, omittedChunks: 0 });
    expect(buildKnowledgeEvidenceMessage(question, responses)).toContain(JSON.stringify(frame));
  });
  it("keeps the matching clause and contiguous context ahead of many large unrelated headers", () => {
    const matchingHeader = { documentId: "matched", title: "Văn bản có căn cứ", sourceType: "uploaded", header: "Số hiệu văn bản phù hợp." };
    const results = [
      { documentId: "matched", chunkId: "before", content: "Điều 4. Nguyên tắc", contextOnly: true },
      { documentId: "matched", chunkId: "hit", content: "Nội dung trả lời đúng câu hỏi." },
      { documentId: "matched", chunkId: "after", content: "Ngoại lệ liền kề đầy đủ.", contextOnly: true },
    ];
    const frame = buildKnowledgeEvidenceFrame([{ documents: [
      ...Array.from({ length: 5 }, (_, index) => ({ documentId: `other-${index}`, title: `Văn bản khác ${index}`, header: "UNRELATED-HEADER-".repeat(150) })),
      matchingHeader,
    ], results }], 900);

    expect(frame.results).toEqual(results);
    expect(frame.documents[0]).toEqual(matchingHeader);
    expect(frame.omittedChunks).toBe(5);
    expect(JSON.stringify(frame)).not.toContain("UNRELATED-HEADER-");
    expect(JSON.stringify(frame).length).toBeLessThanOrEqual(900);
  });
  it("keeps actual identity and marks a whole oversized header as omitted rather than slicing it", () => {
    const document = { documentId: "matched", title: "Văn bản gốc thật", sourceType: "uploaded", header: "FULL-LEGAL-HEADER-".repeat(500) };
    const results = [{ documentId: "matched", chunkId: "hit", content: "Quy định và ngoại lệ đầy đủ." }];
    const frame = buildKnowledgeEvidenceFrame([{ documents: [document], results }], 350);

    expect(frame.results).toEqual(results);
    expect(frame.documents).toEqual([{ documentId: document.documentId, title: document.title,
      sourceType: document.sourceType, headerOmitted: true }]);
    expect(frame.omittedChunks).toBe(1);
    expect(JSON.stringify(frame)).not.toContain("FULL-LEGAL-HEADER-");
    expect(JSON.stringify(frame).length).toBeLessThanOrEqual(350);
  });
  it("never substitutes a smaller stale duplicate when the latest whole chunk or header is too large", () => {
    const frame = buildKnowledgeEvidenceFrame([
      { documents: [{ documentId: "pdf", title: "Old title", header: "OLD-HEADER" }],
        results: [{ chunkId: "same", content: "OLD-CLAUSE" }] },
      { documents: [{ documentId: "pdf", title: "Current title", header: "LATEST-HEADER-".repeat(100) }],
        results: [{ chunkId: "same", content: "LATEST-CLAUSE-".repeat(100) }, { chunkId: "complete", content: "Đoạn nguyên vẹn." }] },
    ], 230);

    expect(frame.results).toEqual([{ chunkId: "complete", content: "Đoạn nguyên vẹn." }]);
    expect(frame.documents).toEqual([{ documentId: "pdf", title: "Current title", headerOmitted: true }]);
    expect(frame.omittedChunks).toBe(2);
    expect(JSON.stringify(frame)).not.toMatch(/OLD-|LATEST-/);
    expect(JSON.stringify(frame).length).toBeLessThanOrEqual(230);
  });
  it("counts serialized envelope and separators within the evidence budget", () => {
    const results = Array.from({ length: 5 }, (_, index) => ({ chunkId: `chunk-${index}`, content: "Đoạn điều khoản nguyên vẹn." }));
    const frame = buildKnowledgeEvidenceFrame([{ documents: [header], results }], 200);

    expect(frame.results.length).toBeGreaterThan(0);
    expect(frame.omittedChunks).toBeGreaterThan(0);
    expect(JSON.stringify(frame).length).toBeLessThanOrEqual(200);
    expect(frame.results.every((result) => results.some((candidate) => JSON.stringify(result) === JSON.stringify(candidate)))).toBe(true);
  });
  it("keeps the default six-thousand-character frame bound with many whole chunks", () => {
    const results = Array.from({ length: 20 }, (_, index) => ({ documentId: "pdf", chunkId: `clause-${index}`, content: `Full clause ${index}. ${"C".repeat(450)}` }));
    const frame = buildKnowledgeEvidenceFrame([{ documents: [header], results }]);

    expect(frame.results.length).toBeGreaterThan(0);
    expect(frame.results.length).toBeLessThan(results.length);
    expect(JSON.stringify(frame).length).toBeLessThanOrEqual(6_000);
    expect(frame.omittedChunks).toBeGreaterThan(0);
  });
  it("deduplicates source evidence, keeps latest results first and ends with the current question", () => {
    const result = buildKnowledgeEvidenceMessage(question, [
      { documents: [header], results: [{ chunkId: "same", content: "old" }, { chunkId: "older", content: "Earlier search" }] },
      { documents: [header], results: [{ chunkId: "neighbor", content: "Neighbor", contextOnly: true }, { chunkId: "same", content: "Latest search" }] },
    ]);
    expect(result.endsWith(question)).toBe(true);
    expect(result.match(/Số hiệu văn bản gốc/g)).toHaveLength(1);
    expect(result).not.toContain('"old"');
    expect(result.indexOf("Neighbor")).toBeLessThan(result.indexOf("Latest search"));
    expect(result.indexOf("Latest search")).toBeLessThan(result.indexOf("Earlier search"));
  });
  it("omits whole oversized chunks instead of cutting a legal exception mid-sentence", () => {
    const result = buildKnowledgeEvidenceMessage(question, [{ results: [
      { chunkId: "oversized", content: "L".repeat(400) }, { chunkId: "complete", content: "Quy tắc và ngoại lệ đầy đủ." },
    ] }], 160);
    expect(result).not.toContain("LLLL");
    expect(result).toContain("Quy tắc và ngoại lệ đầy đủ.");
    expect(result).toContain('"omittedChunks":1');
    expect(result.endsWith(question)).toBe(true);
  });
});
