import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { aiConversation: { findFirst: vi.fn() } } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/access-policy", async (original) => ({ ...await original<typeof import("@/lib/access-policy")>(), buildPolicySubject: vi.fn() }));
vi.mock("../query-plan", async (original) => ({ ...await original<typeof import("../query-plan")>(), executeReadQueryPlan: vi.fn() }));
import { prisma } from "@/lib/db";
import { buildPolicySubject } from "@/lib/access-policy";
import { ForbiddenError } from "@/lib/errors";
import { executeReadQueryPlan } from "../query-plan";
import { getAiConversation } from "../history";

const plan = { resource: "payment", action: "read", aggregate: { operation: "count" } };
const message = { id: "chart-message", requestId: null, role: "ASSISTANT", content: "Biểu đồ", domain: "finance", status: "answered",
  sources: null, confirmations: null, createdAt: new Date("2026-10-13T00:00:00Z"),
  groundedData: { resource: "payment", queryPlan: plan, aggregate: { operation: "count", value: 999 }, visualization: { sourceMessageId: "source-message" } } };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.aiConversation.findFirst).mockResolvedValue({ id: "c1", title: "Demo", messages: [message] } as never);
  vi.mocked(buildPolicySubject).mockResolvedValue({ userId: "u1", role: "CEO", permissions: new Set() });
  vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "payment", action: "read", scopeApplied: true, total: 2, rowCount: 0, results: [], aggregate: { operation: "count", value: 2 } });
});
describe("owned chart history", () => {
  it("restores the user's attachment badge even without a completed AI answer", async () => {
    const document = { name: "contract.pdf", format: "pdf", size: 500, pages: 4, warnings: [] };
    vi.mocked(prisma.aiConversation.findFirst).mockResolvedValue({ id: "c1", title: "Demo", messages: [{ ...message,
      role: "USER", domain: null, status: null, groundedData: { kind: "document_attachment", document } }] } as never);
    const detail = await getAiConversation("u1", "c1");
    expect(detail.messages[0].documents).toEqual([document]);
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });
  it("loads fresh scoped values, never the stored chart snapshot", async () => {
    const detail = await getAiConversation("u1", "c1");
    expect(prisma.aiConversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "c1", userId: "u1", deletedAt: null } }));
    expect(executeReadQueryPlan).toHaveBeenCalledWith(plan, expect.objectContaining({ userId: "u1" }));
    expect(detail.messages[0].charts[0].points[0].value).toBe(2);
  });
  it("omits a chart after access is revoked, without falling back to old numbers", async () => {
    vi.mocked(executeReadQueryPlan).mockRejectedValue(new ForbiddenError("Không còn quyền"));
    expect((await getAiConversation("u1", "c1")).messages[0].charts).toEqual([]);
  });
  it("does not query the DB again for old non-chart messages", async () => {
    vi.mocked(prisma.aiConversation.findFirst).mockResolvedValue({ id: "c1", title: "Demo", messages: [{ ...message, groundedData: null }] } as never);
    expect((await getAiConversation("u1", "c1")).messages[0].charts).toEqual([]);
    expect(buildPolicySubject).not.toHaveBeenCalled();
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });
  it("cannot load another user's conversation or execute its stored query", async () => {
    vi.mocked(prisma.aiConversation.findFirst).mockResolvedValue(null);
    await expect(getAiConversation("u1", "foreign")).rejects.toThrow("Không tìm thấy cuộc hội thoại");
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });
  it("does not return old content if the conversation was deleted while charts refreshed", async () => {
    vi.mocked(prisma.aiConversation.findFirst)
      .mockResolvedValueOnce({ id: "c1", title: "Demo", messages: [message] } as never)
      .mockResolvedValueOnce(null);
    await expect(getAiConversation("u1", "c1")).rejects.toThrow("đã bị xóa");
    expect(executeReadQueryPlan).toHaveBeenCalledOnce();
  });
  it("returns only document metadata, never extracted source text, to the history UI", async () => {
    vi.mocked(prisma.aiConversation.findFirst).mockResolvedValue({ id: "c1", title: "Demo", messages: [{ ...message, domain: "knowledge",
      groundedData: { kind: "uploaded_document", document: { name: "a.txt", format: "txt", size: 100, warnings: [], text: "PRIVATE-SOURCE-TEXT" } } }] } as never);
    const detail = await getAiConversation("u1", "c1");
    expect(detail.messages[0].documents?.[0].name).toBe("a.txt");
    expect(JSON.stringify(detail)).not.toContain("PRIVATE-SOURCE-TEXT");
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });
});
