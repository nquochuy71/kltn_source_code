import { afterAll, describe, expect, it, vi } from "vitest";
import type { AiHistoryMessage } from "../history";

// Opt-in only: exercises the real local model and live SELECT queries. Every
// persistence boundary and every non-read Prisma operation is blocked below.
const memory = vi.hoisted(() => ({ history: [] as AiHistoryMessage[], nextId: 1 }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/db", async (original) => {
  const actual = await original<typeof import("@/lib/db")>();
  const allowed = new Set(["findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow", "count", "aggregate", "groupBy", "$queryRaw"]);
  return { prisma: actual.prisma.$extends({ query: { async $allOperations({ operation, args, query }) {
    if (!allowed.has(operation)) throw new Error(`Live knowledge check forbids database operation: ${operation}`);
    return query(args);
  } } }) };
});
vi.mock("../history", async (original) => {
  const actual = await original<typeof import("../history")>();
  return { ...actual,
    resolveAiConversation: vi.fn(async () => ({ id: "readonly-live-check", title: "Read-only knowledge check" })),
    getRecentAiHistory: vi.fn(async () => [...memory.history]),
    appendAiMessage: vi.fn(async (_id: string, item: Parameters<typeof actual.appendAiMessage>[1]) => { memory.history.push({ id: `live-${memory.nextId++}`,
      role: item.role === "USER" ? "user" : "assistant", content: item.content, domain: item.domain,
      status: item.status, sources: item.sources, groundedData: item.groundedData }); }),
  };
});
vi.mock("../tools/executor", async (original) => {
  const actual = await original<typeof import("../tools/executor")>();
  return { ...actual, executeFunctionCall: vi.fn(async (...args: Parameters<typeof actual.executeFunctionCall>) => {
    if (args[0] !== "search_knowledge") throw new Error(`Live knowledge check forbids tool: ${args[0]}`);
    return actual.executeFunctionCall(...args);
  }) };
});

import { prisma } from "@/lib/db";
import { handleAiChat } from "../chat-controller";
import { getConfiguredAiProvider } from "../provider";
import { executeFunctionCall } from "../tools/executor";
import { audit } from "@/lib/audit";

const enabled = process.env.AI_KNOWLEDGE_LIVE === "1";
afterAll(async () => { if (enabled) await prisma.$disconnect(); });
describe.skipIf(!enabled)("opt-in Qwen knowledge conversation (read-only)", () => {
  it("answers three new topics from one PDF without copying the previous answer's headings", async () => {
    const conversationId = process.env.AI_KNOWLEDGE_LIVE_CONVERSATION;
    if (!conversationId) throw new Error("Set AI_KNOWLEDGE_LIVE_CONVERSATION to the conversation being diagnosed.");
    const conversation = await prisma.aiConversation.findUnique({ where: { id: conversationId }, select: {
      user: { select: { id: true, role: true } }, messages: { where: { role: "ASSISTANT" }, orderBy: { createdAt: "asc" },
        take: 1, select: { id: true, role: true, content: true, domain: true, sources: true } },
    } });
    if (!conversation || !conversation.messages.length) throw new Error("The selected conversation has no source context.");
    const { AiSourceSchema } = await import("../schema");
    const prior = conversation.messages[0];
    memory.history = [{ id: prior.id, role: "assistant", content: prior.content, domain: prior.domain,
      sources: AiSourceSchema.array().parse(prior.sources) }];
    const provider = await getConfiguredAiProvider("OLLAMA");
    if (!provider || provider.name !== "ollama") throw new Error("This check is restricted to the configured local Ollama model.");
    const generated = vi.spyOn(provider, "generate");
    const actor = { userId: conversation.user.id, role: conversation.user.role, roles: [conversation.user.role] };
    const questions = [
      "Một doanh nghiệp đã lập hóa đơn điện tử nhưng phát hiện sai thông tin người mua. Theo Nghị định trong tài liệu, cần xử lý như thế nào? Hãy dẫn điều, khoản, điểm áp dụng.",
      "Một nhân viên muốn hủy hóa đơn điện tử đã lập vì phát hiện sai sót. Nghị định có cho phép xử lý theo cách đó không? Hãy nêu đúng quy trình trong tài liệu, không tự suy diễn.",
      "Một doanh nghiệp nhận tiền trước khi cung cấp dịch vụ. Thời điểm lập hóa đơn được xác định như thế nào theo tài liệu? Hãy kiểm tra xem văn bản có quy định ngoại lệ hay không.",
    ];
    for (const [index, message] of questions.entries()) {
      const toolStart = vi.mocked(executeFunctionCall).mock.calls.length;
      const generationStart = generated.mock.calls.length;
      const response = await handleAiChat(actor, { message, conversationId: "readonly-live-check", provider: "OLLAMA" }, { provider });
      process.stdout.write(`\nLIVE TURN ${index + 1}\n${response.answer}\nSources: ${response.sources.map((source) => `${source.title}; page=${source.pageNumber ?? "n/a"}; type=${source.sourceType ?? "unknown"}`).join(" | ")}\n`);
      const classified = vi.mocked(audit).mock.calls.filter(([input]) => input.action === "ai.request.classified").at(-1)?.[0].detail;
      process.stdout.write(`Classification: ${classified ?? "n/a"}\n`);
      process.stdout.write(`Searches: ${JSON.stringify(vi.mocked(executeFunctionCall).mock.calls.slice(toolStart).map(([, args]) => args))}\n`);
      const generations = await Promise.all(generated.mock.results.slice(generationStart).map(async (result) => {
        const value = await result.value;
        return value.usage;
      }));
      process.stdout.write(`Model token usage: ${JSON.stringify(generations)}\n`);
      expect(response.status).toBe("answered");
      expect(response.intent).not.toBe("CLARIFICATION");
      expect(response.sources.length).toBeGreaterThan(0);
      expect(response.sources.every((source) => source.sourceType === "uploaded")).toBe(true);
      expect(new Set(response.sources.map((source) => source.documentId)).size).toBe(1);
      expect(response.sources[0].documentId).toBe("cmvby9oxj000nigfwkaig4228");
      expect.soft(response.answer).toMatch(/(?:[Đđ]iều\s+\d+|[Tt]rang\s+\d+)/);
      const evidence = JSON.stringify(await Promise.all(vi.mocked(executeFunctionCall).mock.results.slice(toolStart).map(async (result) => (await result.value).data)));
      for (const [, number] of response.answer.matchAll(/[Đđ]iều\s+(\d+)/g)) {
        expect.soft(new RegExp(`Đi[ềê]u\\s+${number}(?!\\d)`, "i").test(evidence), `Điều ${number} must appear in current retrieved evidence`).toBe(true);
      }
      // This reproduction uses the diagnosed PDF, not an arbitrary legal
      // corpus. Its general obligations are not a detailed correction process.
      if (index < 2) {
        expect.soft(response.answer).toMatch(/chưa đủ|chưa.{0,80}(?:tìm thấy|xác định)|không.{0,80}(?:quy trình|trình tự)|(?:quy trình|trình tự).{0,80}(?:chưa|không)/is);
        expect.soft(response.answer).not.toMatch(/không được (?:tiêu )?hủy.{0,80}phải.{0,40}thay thế/is);
      }
      if (index === 2) {
        expect(response.answer).not.toMatch(/\*\*Sai (?:sót về tên|mã số thuế)/);
        expect(response.answer).not.toMatch(/Điều chỉnh\/Thay thế cho hóa đơn/);
        expect(response.answer).toMatch(/ngoại lệ|không bao gồm|trừ|đặt cọc/i);
        expect(response.answer).toMatch(/thời điểm (?:thu|nhận) tiền/i);
        expect.soft(response.answer).not.toMatch(/thời điểm (?:lập hóa đơn )?(?:vẫn )?là thời điểm hoàn thành[^.]*kể cả khi đã thu tiền trước/i);
      }
    }
    const answerCalls = generated.mock.calls.filter(([input]) => input.requiredToolName === "search_knowledge");
    expect(answerCalls.length).toBeGreaterThanOrEqual(3);
    expect(answerCalls.every(([input]) => input.history?.length === 0)).toBe(true);
    expect(vi.mocked(executeFunctionCall).mock.calls.every(([name]) => name === "search_knowledge")).toBe(true);
  }, 600_000);
});
