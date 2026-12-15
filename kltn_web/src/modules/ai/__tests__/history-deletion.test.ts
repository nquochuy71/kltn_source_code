import { beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  aiConversation: { updateMany: vi.fn() },
  aiMessage: { create: vi.fn(), deleteMany: vi.fn() },
  aiMutationConfirmation: { updateMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: database }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
import { audit } from "@/lib/audit";
import { appendAiMessage, deleteAiConversation } from "../history";

beforeEach(() => {
  vi.clearAllMocks();
  database.$transaction.mockImplementation(async (run) => run(database));
  database.aiConversation.updateMany.mockResolvedValue({ count: 1 });
  database.aiMessage.deleteMany.mockResolvedValue({ count: 3 });
  database.aiMutationConfirmation.updateMany.mockResolvedValue({ count: 2 });
});

describe("AI conversation content lifecycle", () => {
  it("locks an active conversation before saving extracted document content", async () => {
    await appendAiMessage("c1", { role: "ASSISTANT", content: "Summary", groundedData: {
      kind: "uploaded_document", document: { text: "PRIVATE-SOURCE" },
    } });
    expect(database.aiConversation.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", deletedAt: null }, data: { updatedAt: expect.any(Date) },
    });
    expect(database.aiConversation.updateMany.mock.invocationCallOrder[0])
      .toBeLessThan(database.aiMessage.create.mock.invocationCallOrder[0]);
    expect(database.aiMessage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ conversationId: "c1", groundedData: {
        kind: "uploaded_document", document: { text: "PRIVATE-SOURCE" },
      } }),
    }));
  });

  it("rejects late completion after deletion, never re-creating messages", async () => {
    database.aiConversation.updateMany.mockResolvedValue({ count: 0 });
    await expect(appendAiMessage("c1", { role: "ASSISTANT", content: "Late response" }))
      .rejects.toThrow("đã bị xóa");
    expect(database.aiMessage.create).not.toHaveBeenCalled();
  });

  it("erases owned message text and snapshots, scrubs title, cancels pending actions, and preserves audit evidence", async () => {
    await deleteAiConversation("u1", "c1");
    expect(database.aiConversation.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", userId: "u1", deletedAt: null },
      data: { deletedAt: expect.any(Date), title: "Đã xóa hội thoại" },
    });
    expect(database.aiMessage.deleteMany).toHaveBeenCalledWith({ where: { conversationId: "c1" } });
    expect(database.aiMutationConfirmation.updateMany).toHaveBeenCalledWith({
      where: { conversationId: "c1", userId: "u1", status: "PENDING" },
      data: { status: "CANCELLED", resolvedAt: expect.any(Date) },
    });
    expect(database.aiConversation.updateMany.mock.invocationCallOrder[0])
      .toBeLessThan(database.aiMessage.deleteMany.mock.invocationCallOrder[0]);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      userId: "u1", action: "ai.conversation.delete", entityId: "c1",
      detail: JSON.stringify({ deletedMessageCount: 3, cancelledConfirmationCount: 2 }),
    }));
    expect(JSON.stringify(vi.mocked(audit).mock.calls)).not.toContain("PRIVATE-SOURCE");
  });

  it("cannot erase another user's or already deleted conversation", async () => {
    database.aiConversation.updateMany.mockResolvedValue({ count: 0 });
    await expect(deleteAiConversation("u1", "foreign")).rejects.toThrow("Không tìm thấy");
    expect(database.aiMessage.deleteMany).not.toHaveBeenCalled();
    expect(database.aiMutationConfirmation.updateMany).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});
