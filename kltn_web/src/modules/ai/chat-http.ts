import "server-only";
import type { AiChatProgressSink, AiChatStreamEvent } from "./chat-stream";
import type { AiChatResponse } from "./schema";
import { AppError } from "@/lib/errors";
import { throwIfAiCancelled } from "./cancellation";

export function streamAiChatResponse(
  run: (onProgress: AiChatProgressSink, signal: AbortSignal) => Promise<AiChatResponse>,
  requestSignal?: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  let closed = false;
  const cancellation = new AbortController();
  const abort = () => cancellation.abort(new AppError("AI_CANCELLED", "Đã dừng xử lý yêu cầu AI.", 499));
  if (requestSignal?.aborted) abort();
  else requestSignal?.addEventListener("abort", abort, { once: true });
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let emittedToken = false;
      const emit = (event: AiChatStreamEvent) => {
        if (closed) return;
        if (event.type === "token" && event.delta) emittedToken = true;
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); }
        catch { closed = true; abort(); }
      };
      void run(emit, cancellation.signal).then((data) => {
        throwIfAiCancelled(cancellation.signal);
        if (!emittedToken && data.answer) emit({ type: "token", delta: data.answer });
        emit({ type: "done", data });
      }).catch((error: unknown) => {
        emit({ type: "error", message: error instanceof AppError ? error.userMessage : "Trợ lý AI đang gặp lỗi. Vui lòng thử lại sau." });
      }).finally(() => {
        requestSignal?.removeEventListener("abort", abort);
        if (!closed) { closed = true; controller.close(); }
      });
    },
    cancel() { closed = true; abort(); requestSignal?.removeEventListener("abort", abort); },
  });
  return new Response(stream, { headers: {
    "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  } });
}
