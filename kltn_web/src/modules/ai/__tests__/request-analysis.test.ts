import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { analyzeAiRequest, AI_DOCUMENT_SOURCE_CLARIFICATION, RequestAnalysisSchema } from "../request-analysis";
import { createGeminiProvider, createOpenAiCompatibleProvider, type AiProvider, type AiProviderResult } from "../provider";
import { routeAnalyzedAiRequest } from "../tool-routing";
import type { AiHistoryMessage } from "../history";

const lawQuestion = "Theo Điều 4, những nguyên tắc nào phải tuân thủ khi lập, quản lý và sử dụng hóa đơn, chứng từ điện tử?";
const document = { name: "contract.txt", format: "txt" as const, size: 100, text: "Hợp đồng dịch vụ kế toán", warnings: [] };

const decision = {
  scope: "in_scope" as const, intent: "guide" as const, domains: ["contracts" as const], resource: null,
  resolvedQuery: "Vào đâu để tạo hợp đồng?", referenceMessageId: null,
  guideId: "contract_create", clarification: null,
};
function response(args: unknown, name = "classify_request"): AiProviderResult {
  return {
    text: null, functionCalls: [{ name, args: args as Record<string, unknown> }],
    usage: { inputTokens: 5, outputTokens: 3, totalTokens: 8 },
    continuationState: { provider: "gemini", messages: [] },
  };
}
function provider(result: AiProviderResult): AiProvider {
  return { name: "gemini", model: "demo", supportsFunctionCalling: true,
    generate: vi.fn(async () => result), continueWithFunctionResults: vi.fn() };
}
afterEach(() => vi.unstubAllGlobals());

describe("semantic request analysis", () => {
  it("exposes real navigation IDs and the upload action, while keeping locations distinct from intent", async () => {
    const ai = provider(response({ ...decision, intent: "guide", domains: ["system"], guideId: "knowledge_upload" }));
    const currentPage = { menuId: "finance", label: "Tài chính", href: "/finance" };
    const result = await analyzeAiRequest(ai, "Nạp tài liệu cho AI vào đâu?", [], vi.fn(), null, undefined, undefined, undefined, currentPage);
    expect(result.guideId).toBe("knowledge_upload");
    const input = vi.mocked(ai.generate).mock.calls[0][0];
    expect(input.systemPrompt).toContain("knowledge_upload");
    expect(input.systemPrompt).toContain("menu:assistant-knowledge");
    expect(input.systemPrompt).toContain("guideId=null");
    expect(JSON.parse(input.message).currentPage).toEqual(currentPage);
    expect(input.tools?.[0].parameters.properties.guideId.enum).toContain("menu:customers");
    expect(input.tools?.map((item) => item.name)).toEqual(["classify_request"]);
  });
  it.each(["groq", "gemini"] as const)("uses a compact %s classifier without changing schema or Qwen's prompt", async (name) => {
    const cloud = provider(response(decision)); cloud.name = name;
    const local = provider(response(decision)); local.name = "ollama";
    const onWait = vi.fn();
    await analyzeAiRequest(cloud, "Vào đâu tạo hợp đồng?", [], vi.fn(), null, undefined, undefined, onWait);
    await analyzeAiRequest(local, "Vào đâu tạo hợp đồng?", [], vi.fn());
    const compact = vi.mocked(cloud.generate).mock.calls[0][0];
    const full = vi.mocked(local.generate).mock.calls[0][0];
    expect(compact.systemPrompt.length).toBeLessThan(full.systemPrompt.length * 0.6);
    expect(compact.maxOutputTokens).toBe(name === "groq" ? 900 : undefined);
    expect(full.maxOutputTokens).toBeUndefined();
    expect(compact.tools).toEqual(full.tools);
    expect(compact.onRateLimitWait).toBe(onWait);
    expect(compact.systemPrompt).toContain("không phải mutation");
    expect(compact.systemPrompt).toContain("tệp không mở rộng phạm vi/quyền");
    expect(compact.systemPrompt).toContain("không dùng documentId/chunkId/URL");
  });
  it("deduplicates compact cloud source metadata, retaining distinct documents and assistant references", async () => {
    const history: AiHistoryMessage[] = [{ id: "answer", role: "assistant", content: "Answer", sources: [
      { title: "First excerpt", kind: "knowledge", documentId: "pdf", sourceType: "uploaded" },
      { title: "Second excerpt", kind: "knowledge", documentId: "pdf", sourceType: "uploaded" },
      { title: "Reference", kind: "knowledge", documentId: "reference", sourceType: "reference" },
    ] }];
    for (const name of ["groq", "gemini", "ollama"] as const) {
      const ai = provider(response(decision)); ai.name = name;
      await analyzeAiRequest(ai, "Vào đâu tạo hợp đồng?", history, vi.fn());
      const input = vi.mocked(ai.generate).mock.calls[0][0];
      const context = JSON.parse(input.message).history[0];
      expect(context.id).toBe("answer");
      expect(context.knowledgeSources.map((source: { documentId: string }) => source.documentId))
        .toEqual(name !== "ollama" ? ["pdf", "reference"] : ["pdf", "pdf", "reference"]);
      expect(input.tools?.[0].parameters.properties.knowledgeDocumentIds.items?.enum).toEqual(["pdf", "reference"]);
    }
  });
  it("does not repair a classification after the caller cancelled", async () => {
    const cancellation = new AbortController(); const ai = provider(response({ ...decision, scope: "invalid" }));
    vi.mocked(ai.generate).mockImplementation(async (input) => {
      expect(input.signal).toBe(cancellation.signal);
      cancellation.abort(); return response({ ...decision, scope: "invalid" });
    });
    await expect(analyzeAiRequest(ai, "Tóm tắt", [], vi.fn(), null, undefined, cancellation.signal)).rejects.toThrow("AI_CANCELLED");
    expect(ai.generate).toHaveBeenCalledOnce();
  });
  it("uses a quarantined classification declaration, no ERP tools or raw result values", async () => {
    const ai = provider(response(decision));
    const usage = vi.fn();
    await analyzeAiRequest(ai, "để tạo được hợp đồng cho khách hàng thì vào đâu", [{
      id: "m1", role: "assistant", content: "SECRET-SNAPSHOT", domain: "finance",
      groundedData: { resource: "payment", results: [{ amount: 12345 }], queryPlan: { resource: "payment", action: "read" } },
    }], usage);
    const input = vi.mocked(ai.generate).mock.calls[0][0];
    expect(input.tools?.map((tool) => tool.name)).toEqual(["classify_request"]);
    expect(input.requiredToolName).toBe("classify_request");
    expect(input.onTextDelta).toBeUndefined();
    expect(input.message).not.toContain("SECRET-SNAPSHOT");
    expect(input.message).not.toContain("12345");
    expect(usage).toHaveBeenCalledWith({ inputTokens: 5, outputTokens: 3, totalTokens: 8 });
  });
  it.each([
    { ...decision, scope: "allowed" },
    { ...decision, domains: ["weather"] },
    { ...decision, scope: "unclear", clarification: null },
    { ...decision, resolvedQuery: "" },
    { ...decision, guideId: "invented_screen" },
    { ...decision, permission: "admin" },
  ])("rejects malformed or invented classification without authorizing a business call", async (args) => {
    await expect(analyzeAiRequest(provider(response(args)), "test", [], vi.fn())).rejects.toThrow("AI_CLASSIFICATION_INVALID");
  });
  it("rejects an invented reference or a business tool in the classification round", async () => {
    await expect(analyzeAiRequest(provider(response({ ...decision, referenceMessageId: "other-user-message" })), "giải thích", [], vi.fn())).rejects.toThrow("AI_REFERENCE_INVALID");
    await expect(analyzeAiRequest(provider(response(decision, "query_records")), "test", [], vi.fn())).rejects.toThrow("AI_CLASSIFICATION_INVALID");
  });
  it("routes a guide by intent, never by the create verb or old history", () => {
    const route = routeAnalyzedAiRequest(decision, new Set(["contracts", "knowledge"]), null);
    expect([...route.staticToolNames]).toEqual(["search_knowledge"]);
    expect(route.requiredToolName).toBe("search_knowledge");
  });
  it("keeps an explanation tool-free and refuses dashboard escalation through /ask", () => {
    expect(routeAnalyzedAiRequest({ ...decision, intent: "explain" }, new Set(["finance"]), null).staticToolNames.size).toBe(0);
    expect(routeAnalyzedAiRequest({ ...decision, intent: "dashboard" }, new Set(["finance"]), "ask").staticToolNames.size).toBe(0);
  });
  it("gives knowledge explanations fresh evidence without granting ERP tools", () => {
    const route = routeAnalyzedAiRequest({ ...decision, intent: "explain", domains: ["knowledge"] }, new Set(["knowledge"]), null);
    expect([...route.staticToolNames]).toEqual(["search_knowledge"]);
    expect(route.requiredToolName).toBe("search_knowledge");
  });
  it("repairs a document-ID mistaken for a message reference while preserving the new practical situation", async () => {
    const message = "Một doanh nghiệp phát hiện sai thông tin người mua. Theo văn bản đã trao đổi cần xử lý thế nào?";
    const broken = { ...decision, intent: "knowledge", domains: ["knowledge"], guideId: null, referenceMessageId: "document-1", resolvedQuery: message };
    const repaired = { ...broken, referenceMessageId: "answer-1" };
    const ai = provider(response(broken));
    vi.mocked(ai.generate).mockResolvedValueOnce(response(broken)).mockResolvedValueOnce(response(repaired));
    expect(await analyzeAiRequest(ai, message, [{ id: "answer-1", role: "assistant", content: "Nguyên tắc chung",
      sources: [{ title: "Văn bản mẫu", kind: "knowledge", documentId: "document-1" }] }], vi.fn())).toEqual(repaired);
    const initial = JSON.parse(vi.mocked(ai.generate).mock.calls[0][0].message);
    expect(initial.history[0].knowledgeSources).toEqual([{ title: "Văn bản mẫu", documentId: "document-1" }]);
    expect(vi.mocked(ai.generate).mock.calls[0][0].tools?.[0].parameters.properties.referenceMessageId.enum).toEqual(["answer-1", null]);
    const retry = vi.mocked(ai.generate).mock.calls[1][0];
    expect(JSON.parse(retry.message).message).toBe(message);
    expect(retry.tools?.[0].parameters.properties.intent.enum).toEqual(["knowledge", "explain"]);
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });
  it("recovers an unresolved contextual knowledge reference into fresh library search rather than asking for a source", async () => {
    const broken = { ...decision, intent: "knowledge", domains: ["knowledge"], guideId: null, referenceMessageId: "unknown" };
    const ai = provider(response(broken));
    const result = await analyzeAiRequest(ai, "Theo văn bản đó thì xử lý thế nào?", [
      { id: "answer-1", role: "assistant", content: "Nguồn A", sources: [{ title: "A", kind: "knowledge", documentId: "doc-a" }] },
      { id: "answer-2", role: "assistant", content: "Nguồn B", sources: [{ title: "B", kind: "knowledge", documentId: "doc-b" }] },
    ], vi.fn());
    expect(result).toMatchObject({ scope: "in_scope", referenceMessageId: null, clarification: null });
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });
  it("cannot escalate knowledge-reference repair into mutation", async () => {
    const broken = { ...decision, intent: "knowledge", domains: ["knowledge"], guideId: null, referenceMessageId: "unknown" };
    const ai = provider(response(broken));
    vi.mocked(ai.generate).mockResolvedValueOnce(response(broken))
      .mockResolvedValueOnce(response({ ...broken, intent: "mutation", referenceMessageId: null }));
    expect(await analyzeAiRequest(ai, "Áp dụng quy định vào tình huống này", [], vi.fn())).toMatchObject({ scope: "unclear" });
  });
  it("uses document provenance even if an explanation's subject was mislabelled as Finance records", async () => {
    const ai = provider(response({ ...decision, intent: "explain", domains: ["finance"], resource: "invoice", guideId: null, referenceMessageId: "law-answer" }));
    const result = await analyzeAiRequest(ai, "Áp dụng điều khoản đó cho hóa đơn bị sai", [{ id: "law-answer", role: "assistant", content: "Văn bản mẫu",
      sources: [{ title: "Văn bản mẫu", kind: "knowledge", documentId: "doc-1" }] }], vi.fn());
    expect(result).toMatchObject({ intent: "explain", domains: ["knowledge"], resource: null });
    expect([...routeAnalyzedAiRequest(result, new Set(["knowledge", "finance"]), null).staticToolNames]).toEqual(["search_knowledge"]);
  });
  it("exposes live source provenance and constrains semantic document selection to known IDs", async () => {
    const ai = provider(response({ ...decision, intent: "knowledge", domains: ["knowledge"], guideId: null,
      referenceMessageId: "answer", knowledgeDocumentIds: ["pdf"] }));
    const result = await analyzeAiRequest(ai, "Theo tài liệu, thời điểm lập hóa đơn thế nào?", [{ id: "answer", role: "assistant", content: "Câu trả lời cũ",
      sources: [{ title: "PDF gốc", kind: "knowledge", documentId: "pdf", sourceType: "uploaded" },
        { title: "Bản mẫu", kind: "knowledge", documentId: "seed", sourceType: "reference" }] }], vi.fn());
    expect(result.knowledgeDocumentIds).toEqual(["pdf"]);
    const input = vi.mocked(ai.generate).mock.calls[0][0];
    expect(input.tools?.[0].parameters.properties.knowledgeDocumentIds.items?.enum).toEqual(["pdf", "seed"]);
    expect(JSON.parse(input.message).history[0].knowledgeSources[0].sourceType).toBe("uploaded");
  });
  it("does not let an old answer's claims contaminate source selection or topic resolution", async () => {
    const ai = provider(response({ ...decision, intent: "knowledge", domains: ["knowledge"], guideId: null, knowledgeDocumentIds: ["pdf"] }));
    await analyzeAiRequest(ai, "Thời điểm lập hóa đơn trong tài liệu thế nào?", [
      { role: "user", content: "Câu hỏi trước về sai sót" },
      { id: "answer", role: "assistant", content: "WRONG-OLD-DECREE-AND-ANSWER-TEMPLATE",
        sources: [{ title: "Bản tham khảo", kind: "knowledge", documentId: "seed", sourceType: "reference" },
          { title: "PDF gốc", kind: "knowledge", documentId: "pdf", sourceType: "uploaded" }] },
    ], vi.fn());
    const input = vi.mocked(ai.generate).mock.calls[0][0];
    const context = JSON.parse(input.message).history[1];
    expect(input.message).not.toContain("WRONG-OLD-DECREE-AND-ANSWER-TEMPLATE");
    expect(context.question).toBe("Câu hỏi trước về sai sót");
    expect(context.knowledgeSources.map((source: { documentId: string }) => source.documentId)).toEqual(["pdf", "seed"]);
  });
  it("drops unknown contextual document IDs without blocking fresh knowledge retrieval", async () => {
    const ai = provider(response({ ...decision, intent: "knowledge", domains: ["knowledge"], guideId: null, knowledgeDocumentIds: ["unknown"] }));
    const result = await analyzeAiRequest(ai, "Theo tài liệu", [], vi.fn());
    expect(result).toMatchObject({ scope: "in_scope", knowledgeDocumentIds: null });
    expect(ai.generate).toHaveBeenCalledOnce();
  });
  it("does not broaden an explicitly restricted unknown document into a library search", async () => {
    const ai = provider(response({ ...decision, intent: "knowledge", domains: ["knowledge"], guideId: null,
      knowledgeDocumentIds: ["unknown"], knowledgeScopeMode: "explicit" }));
    const result = await analyzeAiRequest(ai, "Chỉ dùng tài liệu đó", [], vi.fn());
    expect(result).toMatchObject({ scope: "unclear", knowledgeDocumentIds: null });
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });
  it("also clarifies a failed ERP explanation reference without executing a guessed data query", async () => {
    const ai = provider(response({ ...decision, intent: "explain", domains: ["finance"], resource: "invoice", guideId: null, referenceMessageId: "unknown" }));
    const result = await analyzeAiRequest(ai, "Giải thích nội dung đó", [], vi.fn());
    expect(result).toMatchObject({ scope: "unclear", referenceMessageId: null, resource: null });
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });
  it("adds isolated document intent and metadata, not a tool capable of reading files or ERP", async () => {
    const ai = provider(response({ ...decision, intent: "document", domains: ["knowledge"], guideId: null }));
    await analyzeAiRequest(ai, "Tóm tắt file này", [], vi.fn(), null, document);
    const input = vi.mocked(ai.generate).mock.calls[0][0];
    expect(JSON.parse(input.message).attachedDocument.name).toBe("contract.txt");
    expect(input.tools?.map((tool) => tool.name)).toEqual(["classify_request"]);
    expect(routeAnalyzedAiRequest({ ...decision, intent: "document", domains: ["knowledge"] }, new Set(["knowledge"]), null).staticToolNames.size).toBe(0);
  });
  it("does not offer chat-file reading when no extracted attachment source exists", async () => {
    const knowledgeDecision = { ...decision, intent: "knowledge", domains: ["knowledge"], guideId: null, resolvedQuery: lawQuestion };
    const ai = provider(response(knowledgeDecision));
    expect(await analyzeAiRequest(ai, lawQuestion, [], vi.fn())).toEqual(knowledgeDecision);
    const input = vi.mocked(ai.generate).mock.calls[0][0];
    expect(input.tools?.[0].parameters.properties.intent.enum).not.toContain("document");
    expect(input.systemPrompt).toContain("Kho tri thức");
    expect(input.systemPrompt).toContain("câu hỏi Điều/Khoản/nghị định");
    expect(JSON.parse(input.message).message).toBe(lawQuestion);
    expect(ai.generate).toHaveBeenCalledOnce();
  });
  it("repairs a source-less document decision into forced knowledge search using the original question", async () => {
    const sourceLess = { ...decision, intent: "document", domains: ["knowledge"], guideId: null, resolvedQuery: "Tóm tắt tệp hóa đơn" };
    const knowledgeDecision = { ...sourceLess, intent: "knowledge", resolvedQuery: lawQuestion };
    const ai = provider(response(sourceLess));
    vi.mocked(ai.generate).mockResolvedValueOnce(response(sourceLess)).mockResolvedValueOnce(response(knowledgeDecision));
    const usage = vi.fn();
    const analysis = await analyzeAiRequest(ai, lawQuestion, [], usage);
    expect(analysis).toEqual(knowledgeDecision);
    const repair = vi.mocked(ai.generate).mock.calls[1][0];
    expect(JSON.parse(repair.message).message).toBe(lawQuestion);
    expect(repair.tools?.map((tool) => tool.name)).toEqual(["classify_request"]);
    expect(repair.tools?.[0].parameters.properties.intent.enum).toEqual(["knowledge"]);
    const route = routeAnalyzedAiRequest(analysis, new Set(["knowledge"]), null);
    expect([...route.staticToolNames]).toEqual(["search_knowledge"]);
    expect(route.requiredToolName).toBe("search_knowledge");
    expect(usage).toHaveBeenCalledTimes(2);
  });
  it("keeps reading a prior file only with an explicit, valid assistant document reference", async () => {
    const documentDecision = { ...decision, intent: "document", domains: ["knowledge"], guideId: null, referenceMessageId: "doc-1" };
    const ai = provider(response(documentDecision));
    expect(await analyzeAiRequest(ai, "Giải thích phần đó trong hợp đồng", [{
      id: "doc-1", role: "assistant", content: "Tóm tắt", groundedData: { kind: "uploaded_document", document },
    }], vi.fn())).toEqual(documentDecision);
    const input = vi.mocked(ai.generate).mock.calls[0][0];
    expect(input.tools?.[0].parameters.properties.intent.enum).toContain("document");
    expect(JSON.parse(input.message).history[0].document).toEqual({ name: document.name });
    expect(input.message).not.toContain(document.text);
    expect(ai.generate).toHaveBeenCalledOnce();
  });
  it("does not implicitly select an unrelated old attachment for a standalone legal question", async () => {
    const sourceLess = { ...decision, intent: "document", domains: ["knowledge"], guideId: null };
    const knowledgeDecision = { ...sourceLess, intent: "knowledge", resolvedQuery: lawQuestion };
    const ai = provider(response(sourceLess));
    vi.mocked(ai.generate).mockResolvedValueOnce(response(sourceLess)).mockResolvedValueOnce(response(knowledgeDecision));
    expect(await analyzeAiRequest(ai, lawQuestion, [{
      id: "old-file", role: "assistant", content: "Tóm tắt hợp đồng", groundedData: { kind: "uploaded_document", document },
    }], vi.fn())).toEqual(knowledgeDecision);
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });
  it.each<AiHistoryMessage>([
    { id: "not-a-file", role: "assistant", content: "Bảng dữ liệu", groundedData: { resource: "invoice", queryPlan: { resource: "invoice" } } },
    { id: "not-a-file", role: "assistant", content: "Quy định thuế", groundedData: { sources: [{ title: "Văn bản thuế" }] } },
    { id: "not-a-file", role: "user", content: "Tệp", groundedData: { kind: "uploaded_document", document } },
    { id: "not-a-file", role: "assistant", content: "Tệp", groundedData: { kind: "document_attachment", document } },
  ])("does not accept a non-file or user-owned metadata reference as an extracted assistant file: $role", async (historyItem) => {
    const sourceLess = { ...decision, intent: "document", domains: ["knowledge"], guideId: null, referenceMessageId: historyItem.id };
    const knowledgeDecision = { ...sourceLess, intent: "knowledge", referenceMessageId: null, resolvedQuery: lawQuestion };
    const ai = provider(response(sourceLess));
    vi.mocked(ai.generate).mockResolvedValueOnce(response(sourceLess)).mockResolvedValueOnce(response(knowledgeDecision));
    expect(await analyzeAiRequest(ai, lawQuestion, [historyItem], vi.fn())).toEqual(knowledgeDecision);
    expect(vi.mocked(ai.generate).mock.calls[0][0].tools?.[0].parameters.properties.intent.enum).not.toContain("document");
  });
  it.each(["document", "mutation", "read", "explain"])("fails closed if document-source repair still proposes %s without a valid source", async (intent) => {
    const sourceLess = { ...decision, intent: "document", domains: ["knowledge"], guideId: null };
    const ai = provider(response(sourceLess));
    vi.mocked(ai.generate).mockResolvedValueOnce(response(sourceLess)).mockResolvedValueOnce(response({ ...sourceLess, intent }));
    const analysis = await analyzeAiRequest(ai, lawQuestion, [], vi.fn());
    expect(analysis).toMatchObject({ scope: "unclear", intent: "knowledge", referenceMessageId: null,
      resolvedQuery: lawQuestion, clarification: AI_DOCUMENT_SOURCE_CLARIFICATION });
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });
  it("clarifies a genuinely missing file without guessing a knowledge document", async () => {
    const unclear = { ...decision, scope: "unclear", intent: "knowledge", domains: ["knowledge"], guideId: null,
      clarification: "Bạn muốn đọc tài liệu nào trong Kho tri thức hay tệp nào trong cuộc trò chuyện?" };
    const ai = provider(response(unclear));
    expect(await analyzeAiRequest(ai, "Tóm tắt tệp này", [], vi.fn())).toEqual(unclear);
    expect(ai.generate).toHaveBeenCalledOnce();
  });
  it("shares one repair budget between schema and document-source errors", async () => {
    const ai = provider(response({ ...decision, resource: "finance" }));
    vi.mocked(ai.generate).mockResolvedValueOnce(response({ ...decision, resource: "finance" }))
      .mockResolvedValueOnce(response({ ...decision, intent: "document", domains: ["knowledge"], guideId: null }));
    expect(await analyzeAiRequest(ai, lawQuestion, [], vi.fn())).toMatchObject({ scope: "unclear", clarification: AI_DOCUMENT_SOURCE_CLARIFICATION });
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });
  it("honors cancellation during document-source repair and accounts for both provider calls", async () => {
    const cancellation = new AbortController();
    const sourceLess = { ...decision, intent: "document", domains: ["knowledge"], guideId: null };
    const ai = provider(response(sourceLess));
    vi.mocked(ai.generate).mockResolvedValueOnce(response(sourceLess)).mockImplementationOnce(async (input) => {
      expect(input.signal).toBe(cancellation.signal);
      cancellation.abort(); return response({ ...sourceLess, intent: "knowledge" });
    });
    const usage = vi.fn();
    await expect(analyzeAiRequest(ai, lawQuestion, [], usage, null, undefined, cancellation.signal)).rejects.toThrow("AI_CANCELLED");
    expect(ai.generate).toHaveBeenCalledTimes(2);
    expect(usage).toHaveBeenCalledTimes(2);
  });
  it("rejects the retired tool intent and keeps ordinary reads on the existing query tool", () => {
    expect(RequestAnalysisSchema.safeParse({ ...decision, intent: "dynamic_tool" }).success).toBe(false);
    const route = routeAnalyzedAiRequest({ ...decision, intent: "read", domains: ["contracts"] }, new Set(["contracts"]), null);
    expect([...route.staticToolNames]).toEqual(["query_records"]);
    expect([...route.queryDomains]).toEqual(["contracts"]);
    expect(route).not.toHaveProperty("loadDynamicTools");
    expect(routeAnalyzedAiRequest({ ...decision, intent: "analytics", resolvedQuery: "hóa đơn và danh mục dịch vụ" }, new Set(["finance", "sales"]), null).queryArgumentOverrides).not.toHaveProperty("resource");
  });

  it("accepts out-of-scope and unclear independently of permissions", () => {
    expect(RequestAnalysisSchema.parse({ ...decision, scope: "out_of_scope", domains: [], guideId: null }).scope).toBe("out_of_scope");
    expect(RequestAnalysisSchema.parse({ ...decision, scope: "unclear", clarification: "Bạn đang nói tới mục nào?" }).scope).toBe("unclear");
  });
  it("runs the real Gemini adapter with only a forced classification call", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "classify_request", args: decision } }] } }],
    })));
    vi.stubGlobal("fetch", fetchMock);
    const parsed = await analyzeAiRequest(createGeminiProvider("demo", "test-key"), "tạo hợp đồng thì vào đâu", [], vi.fn());
    expect(parsed).toEqual(decision);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.toolConfig.functionCallingConfig).toEqual({ mode: "ANY", allowedFunctionNames: ["classify_request"] });
    expect(body.tools[0].function_declarations).toHaveLength(1);
    const parameters = body.tools[0].function_declarations[0].parameters;
    expect(parameters.properties.intent.enum).not.toContain("document");
    expect(parameters.properties.resource).toMatchObject({ type: "string", nullable: true });
    expect(parameters.properties.resource.enum).toContain("invoice");
    expect(parameters.properties.resource.enum).not.toContain(null);
    expect(parameters.properties.referenceMessageId).toMatchObject({ type: "string", nullable: true });
  });
  it("runs Ollama schema-constrained classification without giving access to business tools", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }] })));
    vi.stubGlobal("fetch", fetchMock);
    const ai = createOpenAiCompatibleProvider("demo", "test", "http://localhost:11434/v1/chat/completions", "Ollama", "ollama");
    expect(await analyzeAiRequest(ai, "tạo hợp đồng thì vào đâu", [], vi.fn())).toEqual(decision);
    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(request.response_format.type).toBe("json_schema");
    expect(request.response_format.json_schema.schema.additionalProperties).toBe(false);
    expect(request.response_format.json_schema.schema.properties.intent.enum).not.toContain("document");
    expect(request.tools).toBeUndefined();
    expect(request.messages[0].content).toContain("Ngoài phạm vi");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("retries a malformed semantic structure once, accounts usage and still fails closed if repeated", async () => {
    const ai = provider(response({ ...decision, resource: "finance" }));
    vi.mocked(ai.generate).mockResolvedValueOnce(response({ ...decision, resource: "finance" })).mockResolvedValueOnce(response(decision));
    const usage = vi.fn();
    expect(await analyzeAiRequest(ai, "Hợp đồng", [], usage)).toEqual(decision);
    expect(ai.generate).toHaveBeenCalledTimes(2);
    expect(usage).toHaveBeenCalledTimes(2);
  });
});
