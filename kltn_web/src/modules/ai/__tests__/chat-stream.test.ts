import { afterEach, describe, expect, it, vi } from "vitest";
import { requestAiChat } from "../chat-client";
import { getAiActivityMessage, type AiChatStreamEvent } from "../chat-stream";

function streamingResponse(events: AiChatStreamEvent[]): Response {
  const encoder = new TextEncoder();
  const payload = events.map((event) => `${JSON.stringify(event)}\n`).join("");
  const splitAt = Math.max(1, Math.floor(payload.length / 2));
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload.slice(0, splitAt)));
      controller.enqueue(encoder.encode(payload.slice(splitAt)));
      controller.close();
    },
  }), {
    status: 200,
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AI chat stream client", () => {
  it("consumes fragmented status, tool, token and done events", async () => {
    const responseData = {
      requestId: "request-1",
      conversationId: "conversation-1",
      answer: "Có 2 hóa đơn.",
      domain: "finance" as const,
      intent: "DATA_QUERY" as const,
      status: "answered" as const,
      sources: [],
      confirmations: [],
      artifacts: [],
      charts: [],
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(streamingResponse([
      { type: "status", message: "Đang phân tích yêu cầu…" },
      { type: "tool_start", activity: "erp_query" },
      { type: "tool_end", activity: "erp_query" },
      { type: "token", delta: "Có 2 " },
      { type: "token", delta: "hóa đơn." },
      { type: "done", data: responseData },
    ]));
    vi.stubGlobal("fetch", fetchMock);
    const received: string[] = [];

    const result = await requestAiChat("Có bao nhiêu hóa đơn?", undefined, {
      uiContext: { pathname: "/finance" },
      onEvent(event) {
        received.push(event.type);
      },
    }, "OLLAMA");

    expect(received).toEqual(["status", "tool_start", "tool_end", "token", "token"]);
    expect(result).toEqual(responseData);
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(request.provider).toBe("OLLAMA");
    expect(request.uiContext).toEqual({ pathname: "/finance" });
  });

  it("maps public activities to friendly labels without a technical tool name", () => {
    const message = getAiActivityMessage("erp_query", "start");
    expect(message).toBe("Đang truy vấn dữ liệu ERP…");
    expect(message).not.toContain("query_records");
  });
});
