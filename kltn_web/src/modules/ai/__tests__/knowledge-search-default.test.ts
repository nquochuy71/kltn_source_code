import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: vi.fn() } }));
vi.mock("../history", () => ({ resolveAiConversation: vi.fn(), getRecentAiHistory: vi.fn(), appendAiMessage: vi.fn() }));
vi.mock("../permissions", async (original) => ({ ...await original<typeof import("../permissions")>(), buildAiAccessContext: vi.fn() }));
vi.mock("../tools/executor", () => ({ executeFunctionCall: vi.fn() }));
vi.mock("../query-plan", async (original) => ({ ...await original<typeof import("../query-plan")>(), executeReadQueryPlan: vi.fn() }));
vi.mock("../settings", () => ({ getAiProviderSettings: vi.fn(), getAiProviderSecret: vi.fn() }));

import { prisma } from "@/lib/db";
import { handleAiChat } from "../chat-controller";
import { appendAiMessage, getRecentAiHistory, resolveAiConversation, type AiHistoryMessage } from "../history";
import { buildAiAccessContext, type AiAccessContext } from "../permissions";
import type { AiProvider, AiProviderResult } from "../provider";
import { executeReadQueryPlan } from "../query-plan";
import type { RequestAnalysis } from "../request-analysis";
import type { AiSource } from "../schema";
import { executeFunctionCall } from "../tools/executor";

const actor = { userId: "demo", role: "ACCOUNTANT" as const, roles: ["ACCOUNTANT"] };
const access: AiAccessContext = { userId: actor.userId, role: actor.role, permissions: new Set(["ai.chat"]),
  allowedDomains: new Set(["system", "knowledge"]) };
const question = "Nhân viên phát hiện hóa đơn đã phát hành bị sai nên muốn xóa bản ghi rồi tạo hóa đơn mới thì được phép làm vậy hay không?";
const oldAnswer = "OLD-ANSWER-MUST-NOT-BECOME-EVIDENCE";
const answer = "Theo điều khoản thử nghiệm ở trang 8, phải phân biệt xóa dữ liệu ERP với xử lý hóa đơn.";
const base: RequestAnalysis = { scope: "in_scope", intent: "knowledge", domains: ["knowledge"], resource: null,
  resolvedQuery: question, referenceMessageId: "old-answer", guideId: null, clarification: null, knowledgeSourceMode: "primary" };

function source(documentId: string, sourceType: AiSource["sourceType"] = "reference"): AiSource {
  return { title: `Tài liệu ${documentId}`, kind: "knowledge", documentId, reference: `doc-${documentId}`, sourceType };
}
function historyWith(sources: AiSource[]): AiHistoryMessage[] {
  return [{ id: "old-question", role: "user", content: "Giải thích nguyên tắc chung trong tài liệu." },
    { id: "old-answer", role: "assistant", domain: "knowledge", content: oldAnswer, sources }];
}
function result(text: string | null, functionCalls: AiProviderResult["functionCalls"] = []): AiProviderResult {
  return { text, functionCalls, usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 },
    continuationState: { provider: "ollama", messages: [] } };
}
function search(query: string, documentIds?: string[]): AiProviderResult {
  return result(null, [{ name: "search_knowledge", args: { query, ...(documentIds ? { documentIds } : {}) } }]);
}
function provider(decision: Partial<RequestAnalysis>, ...responses: AiProviderResult[]): AiProvider {
  const queue = [result(null, [{ name: "classify_request", args: { ...base, ...decision } }]), ...responses];
  return { name: "ollama", model: "synthetic-model", supportsFunctionCalling: true,
    generate: vi.fn(async () => {
      const response = queue.shift();
      if (!response) throw new Error("Unexpected extra provider call in isolated knowledge search test");
      return response;
    }), continueWithFunctionResults: vi.fn(async () => { throw new Error("Ollama knowledge turns must use fresh evidence synthesis"); }) };
}
function evidence(documentId: string) {
  return { toolName: "search_knowledge", domain: "knowledge" as const, data: {
    results: [{ ...source(documentId, "uploaded"), chunkId: `${documentId}-clause`, pageNumber: 8,
      content: "[Trang 8] Điều khoản thử nghiệm mới: phân biệt dữ liệu phần mềm với hóa đơn đã phát hành." }],
  } };
}
function live(sources: AiSource[]) {
  vi.mocked(getRecentAiHistory).mockResolvedValue(historyWith(sources));
  vi.mocked(prisma.$queryRaw).mockResolvedValue(sources.map((item) => ({ id: item.documentId, title: item.title, sourceUrl: null,
    sourceFileName: item.sourceType === "uploaded" ? `${item.documentId}.pdf` : null,
    createdById: item.sourceType === "managed" ? "manager" : null })));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(buildAiAccessContext).mockResolvedValue(access);
  vi.mocked(resolveAiConversation).mockResolvedValue({ id: "c1", title: "Synthetic conversation" });
  vi.mocked(getRecentAiHistory).mockResolvedValue([]);
  vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
});

describe("knowledge retrieval defaults to the whole permitted KB", () => {
  it.each([undefined, null, "all"] as const)("recovers the three-reference primary-source case with scope %s", async (knowledgeScopeMode) => {
    const references = [source("reference-1"), source("reference-2"), source("reference-3")];
    const oldIds = references.map((item) => item.documentId!);
    live(references);
    const ai = provider({ knowledgeDocumentIds: oldIds, knowledgeScopeMode },
      search("phân biệt xóa dữ liệu ERP và xử lý hóa đơn sai", oldIds),
      search("ngoại lệ và điều kiện trong nguồn vừa tìm được", ["fresh-original"]), result(answer));
    vi.mocked(executeFunctionCall).mockResolvedValue(evidence("fresh-original"));

    const response = await handleAiChat(actor, { message: question, conversationId: "c1" }, { provider: ai });

    expect(response.answer).toBe(answer);
    expect(response.intent).not.toBe("CLARIFICATION");
    expect(executeFunctionCall).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(executeFunctionCall).mock.calls;
    expect(calls[0][1]).not.toHaveProperty("documentIds");
    expect(calls[1][1].documentIds).toEqual(["fresh-original"]);
    expect(response.sources).toEqual(expect.arrayContaining([expect.objectContaining({ documentId: "fresh-original" })]));
    expect(response.sources.every((item) => !oldIds.includes(item.documentId ?? ""))).toBe(true);
    for (const [input] of vi.mocked(ai.generate).mock.calls.slice(1)) {
      expect(input.history).toEqual([]);
      expect(`${input.systemPrompt}\n${input.message}`).not.toContain(oldAnswer);
    }
    expect(vi.mocked(ai.generate).mock.calls[2][0].message).toContain("Điều khoản thử nghiệm mới");
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
    expect(appendAiMessage).toHaveBeenCalledWith("c1", expect.objectContaining({ role: "ASSISTANT", content: answer }));
  });

  it("does not ask users to choose among several old originals before searching", async () => {
    live([source("original-1", "uploaded"), source("original-2", "managed")]);
    const ai = provider({ knowledgeDocumentIds: ["original-1", "original-2"] },
      search("quy trình xử lý sai sót", ["original-1"]), result(answer));
    vi.mocked(executeFunctionCall).mockResolvedValue(evidence("another-original"));

    const response = await handleAiChat(actor, { message: question, conversationId: "c1" }, { provider: ai });

    expect(response.answer).toBe(answer);
    expect(executeFunctionCall).toHaveBeenCalledOnce();
    expect(vi.mocked(executeFunctionCall).mock.calls[0][1]).not.toHaveProperty("documentIds");
  });

  it("does not inherit an old document restriction for an independent new question", async () => {
    live([source("old-original", "uploaded")]);
    const message = "Thời điểm lập hóa đơn khi nhận tiền trước được xác định thế nào?";
    const ai = provider({ resolvedQuery: message, referenceMessageId: null, knowledgeDocumentIds: null },
      search(message, ["old-original"]), result(answer));
    vi.mocked(executeFunctionCall).mockResolvedValue(evidence("advance-payment-document"));

    const response = await handleAiChat(actor, { message, conversationId: "c1" }, { provider: ai });

    expect(response.answer).toBe(answer);
    expect(vi.mocked(executeFunctionCall).mock.calls[0][1]).not.toHaveProperty("documentIds");
  });

  it("can broaden again after refining to a document discovered in this turn", async () => {
    const ai = provider({ referenceMessageId: null }, search("tìm quy định chung"),
      search("kiểm tra điều kiện", ["fresh-original"]), search("tìm văn bản bổ sung"), result(answer));
    vi.mocked(executeFunctionCall).mockResolvedValue(evidence("fresh-original"));

    await handleAiChat(actor, { message: question }, { provider: ai });

    const calls = vi.mocked(executeFunctionCall).mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[0][1]).not.toHaveProperty("documentIds");
    expect(calls[1][1].documentIds).toEqual(["fresh-original"]);
    expect(calls[2][1]).not.toHaveProperty("documentIds");
  });

  it("drops a model filter if even one selected ID was not returned in this turn", async () => {
    live([source("old-original", "uploaded")]);
    const ai = provider({}, search("tìm nguồn mới"),
      search("đối chiếu thêm", ["fresh-original", "old-original"]), result(answer));
    vi.mocked(executeFunctionCall).mockResolvedValue(evidence("fresh-original"));

    await handleAiChat(actor, { message: question, conversationId: "c1" }, { provider: ai });

    expect(vi.mocked(executeFunctionCall).mock.calls[1][1]).not.toHaveProperty("documentIds");
  });

  it("does not authorize narrowing from IDs inside a failed tool response", async () => {
    const ai = provider({ referenceMessageId: null }, search("tìm lần đầu"),
      search("thử lại", ["untrusted-id"]), result(answer));
    vi.mocked(executeFunctionCall).mockResolvedValueOnce({ toolName: "search_knowledge", domain: "knowledge", data: {
      error: "Synthetic search failure", results: [{ ...source("untrusted-id"), content: "Not successful evidence" }],
    } }).mockResolvedValueOnce(evidence("fresh-original"));

    await handleAiChat(actor, { message: question }, { provider: ai });

    expect(vi.mocked(executeFunctionCall).mock.calls[1][1]).not.toHaveProperty("documentIds");
  });

  it("pins a user's explicit-only selection on every round, overriding model IDs", async () => {
    live([source("selected-original", "uploaded"), source("other-original", "uploaded")]);
    const message = "Chỉ dùng tài liệu selected-original để phân tích tình huống này.";
    const ai = provider({ knowledgeScopeMode: "explicit", knowledgeDocumentIds: ["selected-original"], resolvedQuery: message },
      search("quy trình cụ thể", ["other-original"]), search("điều kiện và ngoại lệ"), result(answer));
    vi.mocked(executeFunctionCall).mockResolvedValue(evidence("selected-original"));

    const response = await handleAiChat(actor, { message, conversationId: "c1" }, { provider: ai });

    expect(response.answer).toBe(answer);
    expect(executeFunctionCall).toHaveBeenCalledTimes(2);
    expect(vi.mocked(executeFunctionCall).mock.calls.every(([, args]) => JSON.stringify(args.documentIds) === JSON.stringify(["selected-original"]))).toBe(true);
  });

  it("keeps an explicit reference-only selection rather than silently swapping it for an original", async () => {
    live([source("selected-reference"), source("other-original", "uploaded")]);
    const ai = provider({ knowledgeScopeMode: "explicit", knowledgeDocumentIds: ["selected-reference"] },
      search("đọc riêng bản tham khảo này"), result(answer));
    vi.mocked(executeFunctionCall).mockResolvedValue({ toolName: "search_knowledge", domain: "knowledge", data: {
      results: [{ ...source("selected-reference"), content: "Nội dung bản tham khảo được người dùng chỉ định." }],
    } });

    await handleAiChat(actor, { message: "Chỉ dùng bản tham khảo selected-reference.", conversationId: "c1" }, { provider: ai });

    expect(vi.mocked(executeFunctionCall).mock.calls[0][1].documentIds).toEqual(["selected-reference"]);
  });
});
