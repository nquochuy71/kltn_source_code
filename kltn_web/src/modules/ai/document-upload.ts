import "server-only";
import { AppError, ValidationError } from "@/lib/errors";
import { AI_DOCUMENT_MAX_BYTES } from "./document-schema";

/** Bound the actual stream, including requests without Content-Length. */
export async function readAiDocumentForm(request: Request, maxBytes = AI_DOCUMENT_MAX_BYTES): Promise<FormData> {
  const limit = maxBytes + 64 * 1024;
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > limit) throw new AppError("AI_FILE_TOO_LARGE", `Mỗi tệp tối đa ${maxBytes / 1024 / 1024} MB.`, 413);
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data") || !request.body) {
    throw new ValidationError("Gửi một tệp đính kèm hợp lệ.");
  }
  const reader = request.body.getReader();
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]);
  const assertActive = () => {
    if (!signal.aborted) return;
    throw new AppError(request.signal.aborted ? "AI_CANCELLED" : "AI_UPLOAD_TIMEOUT",
      request.signal.aborted ? "Đã dừng tải tệp." : "Tải tệp quá 60 giây. Vui lòng thử lại với kết nối ổn định hơn.",
      request.signal.aborted ? 499 : 408);
  };
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      assertActive();
      const { done, value } = await reader.read();
      assertActive();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new AppError("AI_FILE_TOO_LARGE", `Mỗi tệp tối đa ${maxBytes / 1024 / 1024} MB.`, 413);
      }
      chunks.push(value);
    }
  } catch (error) {
    assertActive();
    throw error;
  } finally { signal.removeEventListener("abort", abort); reader.releaseLock(); }
  try {
    const form = await new Response(Buffer.concat(chunks), { headers: { "content-type": request.headers.get("content-type")! } }).formData();
    assertActive();
    return form;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new ValidationError("Dữ liệu tệp đính kèm không hợp lệ. Vui lòng gửi lại.");
  }
}
