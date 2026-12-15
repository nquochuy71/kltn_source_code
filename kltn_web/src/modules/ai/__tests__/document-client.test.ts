import { afterEach, describe, expect, it, vi } from "vitest";
import { requestAiChat } from "../chat-client";

afterEach(() => vi.unstubAllGlobals());
describe("AI file chat transport", () => {
  it("uses multipart upload, preserving the provider, conversation and streamed result", async () => {
    const data = { requestId: "req", conversationId: "owned", answer: "Nội dung tóm tắt" };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response([
      JSON.stringify({ type: "accepted", conversationId: "owned" }), JSON.stringify({ type: "status", message: "Đang đọc phần 1/2" }), JSON.stringify({ type: "done", data }), "",
    ].join("\n"), { headers: { "content-type": "application/x-ndjson" } }));
    vi.stubGlobal("fetch", fetchMock);
    const onEvent = vi.fn(); const file = new File(["Hợp đồng"], "contract.txt");
    expect(await requestAiChat("Tóm tắt", "owned", { onEvent }, "OLLAMA", file)).toEqual(data);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/ai/documents/summarize"); expect(init?.headers).toBeUndefined();
    const form = init?.body as FormData;
    expect(form.get("file")).toBe(file); expect(form.get("provider")).toBe("OLLAMA");
    expect(form.get("conversationId")).toBe("owned"); expect(onEvent).toHaveBeenCalledTimes(2);
    expect(onEvent).toHaveBeenCalledWith({ type: "accepted", conversationId: "owned" });
  });
  it("retains the existing JSON transport for normal questions", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ type: "done", data: { answer: "Hướng dẫn" } }), { headers: { "content-type": "application/x-ndjson" } }));
    vi.stubGlobal("fetch", fetchMock);
    await requestAiChat("Vào đâu tạo hóa đơn?");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/ai/chat");
    expect(typeof fetchMock.mock.calls[0][1]?.body).toBe("string");
  });
});
