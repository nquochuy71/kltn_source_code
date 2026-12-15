import type { getInvoiceTransferStatusAction } from "@/modules/finance/bank-transfer-actions";

type StatusResult = Awaited<ReturnType<typeof getInvoiceTransferStatusAction>>;
export type InvoiceTransferProgress = Extract<StatusResult, { success: true }> ["data"];

/** One outstanding request; no background polling, no updates after closing the dialog. */
export function startInvoiceTransferPolling({ invoiceId, query, onProgress, onError, visibility = document }: {
  invoiceId: string;
  query: (input: { invoiceId: string }) => Promise<StatusResult>;
  onProgress: (progress: InvoiceTransferProgress) => void;
  onError: (message: string | null, paused: boolean) => void;
  visibility?: Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;
}) {
  let active = true;
  let completed = false;
  let failures = 0;
  let inFlight = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => { if (active && !completed && failures < 3 && !visibility.hidden) timer = setTimeout(() => void poll(), 5000); };
  async function poll() {
    if (!active || completed || inFlight || visibility.hidden || failures >= 3) return;
    inFlight = true;
    try {
      const result = await query({ invoiceId });
      if (!active) return;
      if (!result.success) throw new Error(result.error);
      failures = 0;
      onError(null, false);
      onProgress(result.data);
      completed = result.data.status === "DRAFT" || BigInt(result.data.remaining) <= 0n;
    } catch (cause) {
      if (!active) return;
      failures += 1;
      onError(cause instanceof Error ? cause.message : "Chưa thể kiểm tra trạng thái thanh toán.", failures >= 3);
    } finally { inFlight = false; schedule(); }
  }
  function onVisibilityChange() {
    clearTimeout(timer);
    if (!visibility.hidden) void poll();
  }
  visibility.addEventListener("visibilitychange", onVisibilityChange);
  void poll();
  return () => { active = false; clearTimeout(timer); visibility.removeEventListener("visibilitychange", onVisibilityChange); };
}
