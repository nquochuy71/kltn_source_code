import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { AppError } from "@/lib/errors";
import { createAiOperationSignal, throwIfAiCancelled, waitForAiOperation } from "../cancellation";
import { streamAiChatResponse } from "../chat-http";
import { requestAiChat } from "../chat-client";
import { createGeminiProvider, createOpenAiCompatibleProvider, type AiProviderInput } from "../provider";

const input: AiProviderInput = { systemPrompt: "Demo", message: "Tóm tắt hợp đồng", domain: "knowledge",
  intent: "DOCUMENT_SUMMARY", allowedDomainLabels: [] };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("AI cancellation and overall deadlines", () => {
  it("separates a user cancellation from the bounded operation timeout", async () => {
    vi.useFakeTimers();
    const parent = new AbortController();
    const cancelled = createAiOperationSignal(parent.signal, 100);
    const slow = createAiOperationSignal(undefined, 100);
    parent.abort();
    expect(() => throwIfAiCancelled(cancelled.signal)).toThrow("AI_CANCELLED");
    await vi.advanceTimersByTimeAsync(100);
    expect(() => throwIfAiCancelled(slow.signal)).toThrow("AI_OPERATION_TIMEOUT");
    cancelled.dispose(); slow.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts work when the browser cancels the response body", async () => {
    let signal: AbortSignal | undefined;
    const finished = vi.fn();
    const response = streamAiChatResponse(async (_progress, operationSignal) => {
      signal = operationSignal;
      try { return await waitForAiOperation(new Promise<never>(() => undefined), operationSignal); }
      finally { finished(); }
    });
    await response.body!.cancel();
    await vi.waitFor(() => expect(finished).toHaveBeenCalledOnce());
    expect(signal?.aborted).toBe(true);
  });

  it("propagates Request.signal without emitting an invented completed answer", async () => {
    const parent = new AbortController();
    const response = streamAiChatResponse(async (_progress, signal) =>
      waitForAiOperation(new Promise<never>(() => undefined), signal), parent.signal);
    parent.abort();
    const result = await response.text();
    expect(result).toContain('"type":"error"');
    expect(result).toContain("Đã dừng"); expect(result).not.toContain('"type":"done"');
  });

  it.each(["gemini", "openrouter"] as const)("cancels %s fetch without a retry or tool repair", async (name) => {
    const parent = new AbortController();
    let upstreamSignal: AbortSignal | null | undefined;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      upstreamSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const provider = name === "gemini" ? createGeminiProvider("demo", "demo-key")
      : createOpenAiCompatibleProvider("demo", "demo-key", "https://example.test/chat", "OpenRouter", "openrouter");
    const operation = provider.generate({ ...input, signal: parent.signal });
    const rejected = expect(operation).rejects.toMatchObject({ code: "AI_CANCELLED" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    parent.abort(); await rejected;
    expect(upstreamSignal?.aborted).toBe(true); expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("cancels the upstream SSE reader after partial text and does not retry", async () => {
    const parent = new AbortController(); const cancel = vi.fn(); const onTextDelta = vi.fn(() => parent.abort());
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Một phần"}}]}\n\n'));
    }, cancel });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createOpenAiCompatibleProvider("demo", "demo-key", "https://example.test/chat", "OpenRouter", "openrouter");
    await expect(provider.generate({ ...input, signal: parent.signal, onTextDelta })).rejects.toMatchObject({ code: "AI_CANCELLED" });
    expect(onTextDelta).toHaveBeenCalledOnce(); expect(cancel).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("passes the browser signal to fetch and cancels a stalled NDJSON reader", async () => {
    const parent = new AbortController(); const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(new TextEncoder().encode('{"type":"status","message":"Đang đọc"}\n'));
    }, cancel }), { headers: { "content-type": "application/x-ndjson" } });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response); vi.stubGlobal("fetch", fetchMock);
    const operation = requestAiChat("Tóm tắt", undefined, { signal: parent.signal });
    const rejected = expect(operation).rejects.toBeInstanceOf(AppError);
    await vi.waitFor(() => expect(response.body?.locked).toBe(true));
    parent.abort(); await rejected;
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(parent.signal);
    expect(cancel).toHaveBeenCalledOnce();
  });
});
