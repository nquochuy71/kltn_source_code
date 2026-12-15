import { AppError } from "@/lib/errors";

/** Upper bound for one interactive request, including extraction and every model round. */
export const AI_OPERATION_TIMEOUT_MS = 240_000;
/** Documents include OCR/classification plus bounded sequential model rounds. */
export const AI_DOCUMENT_OPERATION_TIMEOUT_MS = 480_000;

export function throwIfAiCancelled(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof AppError) throw signal.reason;
  if (signal.reason instanceof Error && signal.reason.name === "TimeoutError") {
    throw new AppError("AI_PROVIDER_TIMEOUT", "Model AI phản hồi quá thời gian cho phép.", 504);
  }
  throw new AppError("AI_CANCELLED", "Đã dừng xử lý yêu cầu AI.", 499);
}

export function normalizeAiCancellation(error: unknown, signal?: AbortSignal): unknown {
  if (signal?.aborted) {
    try { throwIfAiCancelled(signal); } catch (cancelled) { return cancelled; }
  }
  return error;
}

export function createAiOperationSignal(parent?: AbortSignal, timeoutMs = AI_OPERATION_TIMEOUT_MS) {
  const controller = new AbortController();
  const abort = () => controller.abort(new AppError("AI_CANCELLED", "Đã dừng xử lý yêu cầu AI.", 499));
  if (parent?.aborted) abort();
  else parent?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new AppError("AI_OPERATION_TIMEOUT",
    "Yêu cầu AI đã hết thời gian xử lý. Model hoặc bước đọc tệp có thể đang chậm; số trang không quyết định tốc độ. Hãy thử lại hoặc chọn model nhanh hơn.", 504)), timeoutMs);
  // A deadline must not keep an otherwise finished server process alive.
  if (typeof timer === "object" && "unref" in timer) timer.unref();
  return { signal: controller.signal, dispose: () => {
    clearTimeout(timer); parent?.removeEventListener("abort", abort);
  } };
}

/** Race non-cancellable lookups; callers still propagate signal to network/process work. */
export async function waitForAiOperation<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  throwIfAiCancelled(signal);
  if (!signal) return operation;
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      try { throwIfAiCancelled(signal); } catch (error) { reject(error); }
    };
    signal.addEventListener("abort", abort, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export function delayAiRetry(ms: number, signal?: AbortSignal): Promise<void> {
  throwIfAiCancelled(signal);
  return new Promise((resolve, reject) => {
    const finish = () => { signal?.removeEventListener("abort", abort); resolve(); };
    const timer = setTimeout(finish, ms);
    const abort = () => {
      clearTimeout(timer); signal?.removeEventListener("abort", abort);
      try { throwIfAiCancelled(signal); } catch (error) { reject(error); }
    };
    signal?.addEventListener("abort", abort, { once: true });
  });
}
