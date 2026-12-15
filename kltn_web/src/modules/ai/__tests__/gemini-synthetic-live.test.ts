import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getConfiguredAiProvider, type AiTokenUsage } from "../provider";
import { analyzeAiRequest } from "../request-analysis";
import { buildKnowledgeSystemPrompt } from "../prompts";
import { buildKnowledgeEvidenceFrame } from "../knowledge-context";
import { KnowledgeSearchMemory } from "../knowledge-search-memory";
import { AI_FUNCTION_DECLARATIONS } from "../tools/tool-declarations";

// Requires explicit permission to send application prompt/schema + fake data.
// No controller, history, audit, usage writes, business tools or real documents.
const enabled = process.env.KLTN_GEMINI_SYNTHETIC_LIVE === "1";
afterAll(async () => { vi.unstubAllGlobals(); if (enabled) await prisma.$disconnect(); });

describe.skipIf(!enabled)("opt-in Gemini three-call synthetic roundtrip", () => {
  it("classifies, selects a search and answers from synthetic evidence with tools still available", async () => {
    const originalFetch = globalThis.fetch;
    let httpCalls = 0;
    vi.stubGlobal("fetch", (async (url: string | URL | Request, init?: RequestInit) => {
      const target = new URL(typeof url === "string" ? url : url instanceof URL ? url.href : url.url);
      if (target.origin !== "https://generativelanguage.googleapis.com" || target.searchParams.has("key")) throw new AppError("LIVE_ENDPOINT", "Unexpected live test endpoint.", 500);
      if (httpCalls >= 3) throw new AppError("LIVE_CALL_BUDGET", "Reached the three authorized HTTP calls, including retries. No further request sent.", 429);
      httpCalls++;
      return originalFetch(url, init);
    }) as typeof fetch);
    const provider = await getConfiguredAiProvider("GEMINI");
    if (!provider || provider.name !== "gemini") throw new Error("Gemini is not configured/enabled.");
    const signal = AbortSignal.timeout(220_000);
    const usage: AiTokenUsage[] = [];
    const report = (phase: string, status: string) => process.stdout.write(JSON.stringify({
      syntheticGeminiCheck: status, phase, model: provider.model, httpCalls, usage,
    }) + "\n");
    const question = "Hãy nêu nguyên tắc đối chiếu thông tin trước khi lập hóa đơn theo SOP thử nghiệm trong Kho tri thức.";
    const analysis = await analyzeAiRequest(provider, question, [], (item) => usage.push(item), null, undefined, signal);
    report("classification", analysis.scope === "in_scope" && analysis.intent === "knowledge" ? "PASS" : "FAIL");
    expect(analysis.scope).toBe("in_scope"); expect(analysis.intent).toBe("knowledge");
    const search = AI_FUNCTION_DECLARATIONS.find((tool) => tool.name === "search_knowledge");
    if (!search) throw new Error("Missing search declaration");
    const input = { systemPrompt: buildKnowledgeSystemPrompt(), message: question, history: [], tools: [search],
      requiredToolName: search.name, domain: "knowledge" as const, intent: "KNOWLEDGE_SEARCH" as const, allowedDomainLabels: [], signal };
    const first = await provider.generate(input); usage.push(first.usage);
    report("search-selection", first.functionCalls.some((call) => call.name === search.name) ? "PASS" : "FAIL");
    expect(first.functionCalls.some((call) => call.name === search.name)).toBe(true);
    const evidence = { documents: [{ documentId: "synthetic-doc", title: "SOP thử nghiệm SYN-001", sourceType: "managed", header: "SOP thử nghiệm SYN-001. Dữ liệu giả, không phải quy định pháp luật." }],
      results: [{ documentId: "synthetic-doc", chunkId: "synthetic-clause", title: "SOP thử nghiệm SYN-001", sourceType: "managed", pageNumber: 1,
        content: "Mục 1. Trước khi lập hóa đơn: đối chiếu tên và mã số thuế người mua; đối chiếu số tiền với hồ sơ dịch vụ. Đây là SOP giả để kiểm thử, không phải quy định pháp luật." }] };
    const journal = new KnowledgeSearchMemory();
    const functionResults = first.functionCalls.map((item) => {
      expect(item.name).toBe(search.name);
      return { name: item.name, response: { ...buildKnowledgeEvidenceFrame([evidence]), search: journal.record(item.args, evidence) } };
    });
    const final = await provider.continueWithFunctionResults({ ...input, requiredToolName: undefined }, first.continuationState,
      functionResults);
    usage.push(final.usage);
    // Emit safe diagnostics before assertions so a failed synthesis is not
    // mistaken for a successful live check. Never print prompts/results/keys.
    report("native-synthesis", final.functionCalls.length === 0 ? "ANSWER" : "SEARCH_CONTINUES");
    expect(final.functionCalls).toHaveLength(0);
    expect(final.text).toMatch(/mã số thuế|MST/i); expect(final.text).toMatch(/số tiền/i);
    expect(httpCalls).toBeLessThanOrEqual(3);
    process.stdout.write(JSON.stringify({ syntheticGeminiCheck: "PASS", model: provider.model, httpCalls, steps: 3, usage }) + "\n");
  }, 230_000);
});
