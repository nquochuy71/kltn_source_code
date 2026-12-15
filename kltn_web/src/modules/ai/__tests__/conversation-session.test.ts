import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAiConversationHistory, listAiConversationHistory, requestAiChat } from "../chat-client";
import { AiConversationSession } from "../conversation-session";
import type { AiChatResponse } from "../schema";

vi.mock("../chat-client", () => ({
  getAiConversationHistory: vi.fn(), listAiConversationHistory: vi.fn(), requestAiChat: vi.fn(),
}));

const response: AiChatResponse = {
  requestId: "reply", conversationId: "conversation", answer: "Dashboard đã sẵn sàng để xác nhận.",
  domain: "system", intent: "DATA_QUERY", status: "answered", sources: [], artifacts: [], charts: [],
  confirmations: [{ id: "draft", resource: "dashboard", action: "create", status: "pending", summary: "Tạo dashboard hiệu suất", expiresAt: "2026-12-14T12:00:00Z" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listAiConversationHistory).mockResolvedValue([]);
});

describe("dashboard AI conversation session", () => {
  it("keeps one streamed request and its confirmation across view subscriptions", async () => {
    const session = new AiConversationSession();
    const reserve = Promise.withResolvers<AiChatResponse>();
    vi.mocked(requestAiChat).mockReturnValue(reserve.promise);
    const workspace = vi.fn();
    const leaveWorkspace = session.subscribe(workspace);
    await session.initialize();

    const prompt = "/dashboard Tạo dashboard hiệu suất";
    expect(session.submit(prompt, { pathname: "/assistant", provider: "GEMINI" })).toBe(true);
    const handlers = vi.mocked(requestAiChat).mock.calls[0][2];
    handlers?.onEvent?.({ type: "accepted", conversationId: "conversation" });
    leaveWorkspace();
    workspace.mockClear();

    handlers?.onEvent?.({ type: "status", message: "Đang tổng hợp dữ liệu…" });
    const returnToAssistant = vi.fn();
    const leaveAssistant = session.subscribe(returnToAssistant);
    await session.initialize();
    expect(session.getSnapshot()).toMatchObject({ activeConversationId: "conversation", isSubmitting: true, activityMessage: "Đang tổng hợp dữ liệu…" });
    expect(session.submit(prompt, { pathname: "/finance" })).toBe(false);
    expect(handlers?.signal?.aborted).toBe(false);
    expect(listAiConversationHistory).toHaveBeenCalledOnce();
    leaveAssistant();

    reserve.resolve(response);
    await vi.waitFor(() => expect(session.getSnapshot().isSubmitting).toBe(false));
    expect(session.getSnapshot().messages).toMatchObject([
      { role: "user", content: prompt },
      { id: "reply", role: "assistant", content: response.answer, meta: { confirmations: response.confirmations } },
    ]);
    expect(requestAiChat).toHaveBeenCalledOnce();
    expect(getAiConversationHistory).not.toHaveBeenCalled();
    expect(workspace).not.toHaveBeenCalled();
  });

  it("allows a returning view to explicitly stop the original request", async () => {
    const session = new AiConversationSession();
    await session.initialize();
    vi.mocked(requestAiChat).mockImplementation((_prompt, _id, handlers) => new Promise((_resolve, reject) => {
      handlers?.signal?.addEventListener("abort", () => reject(new Error("stopped")), { once: true });
    }));
    const leave = session.subscribe(vi.fn());
    session.submit("Thống kê công việc", { pathname: "/assistant" });
    leave();
    const signal = vi.mocked(requestAiChat).mock.calls[0][2]?.signal;
    expect(signal?.aborted).toBe(false);
    session.stop();
    await vi.waitFor(() => expect(session.getSnapshot().isSubmitting).toBe(false));
    expect(signal?.aborted).toBe(true);
    expect(session.getSnapshot().error).toContain("Đã dừng xử lý yêu cầu AI");
    expect(session.getSnapshot().messages).toHaveLength(1);
  });

  it("discards late replies when the authenticated layout is disposed", async () => {
    const session = new AiConversationSession();
    await session.initialize();
    const reserve = Promise.withResolvers<AiChatResponse>();
    vi.mocked(requestAiChat).mockReturnValue(reserve.promise);
    session.submit("Dữ liệu của người dùng trước", { pathname: "/assistant" });
    const signal = vi.mocked(requestAiChat).mock.calls[0][2]?.signal;
    session.dispose();
    reserve.resolve(response);
    await reserve.promise;
    expect(signal?.aborted).toBe(true);
    expect(session.getSnapshot().messages).toEqual([]);
    expect(session.getSnapshot().activeConversationId).toBeNull();
  });
});
