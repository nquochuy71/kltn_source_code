import { setTimeout as delay } from "node:timers/promises";

/** Do not register scheduled work while the HTTP server is still starting. */
export async function waitForBackend(appUrl, { timeoutMs = 120_000, intervalMs = 1_000, requestTimeoutMs = 5_000, signal } = {}) {
  const deadline = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
  const url = new URL("/api/health", appUrl);
  while (!deadline.aborted) {
    try {
      const response = await fetch(url, { cache: "no-store", redirect: "error",
        signal: AbortSignal.any([deadline, AbortSignal.timeout(requestTimeoutMs)]) });
      const payload = await response.json();
      if (response.ok && payload?.service === "kltn-web" && payload.status === "ok") return;
    } catch {
      // Connection refusal and compilation-time responses are expected here.
    }
    await delay(intervalMs, undefined, { signal: deadline }).catch(() => {});
  }
  if (signal?.aborted) throw signal.reason;
  throw new Error("Backend chưa sẵn sàng sau thời gian chờ; Cron Worker chưa được khởi động.");
}

export function isSkippedCronResponse(status, payload) {
  return status === 409 && (payload?.data ?? payload)?.status === "SKIPPED";
}
