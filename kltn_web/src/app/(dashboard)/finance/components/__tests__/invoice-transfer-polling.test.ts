import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startInvoiceTransferPolling, type InvoiceTransferProgress } from "../invoice-transfer-polling";

function status(overrides: Partial<InvoiceTransferProgress> = {}) {
  return { success: true as const, data: { invoiceId: "invoice-test", status: "POSTED" as const, amount: "10000000", paidAmount: "0", remaining: "10000000", latestPaymentAt: null, ...overrides } };
}

function harness(query = vi.fn().mockResolvedValue(status()), hidden = false) {
  const visibility = Object.assign(new EventTarget(), { hidden });
  const onProgress = vi.fn();
  const onError = vi.fn();
  const stop = startInvoiceTransferPolling({ invoiceId: "invoice-test", query, onProgress, onError, visibility });
  return { query, visibility, onProgress, onError, stop };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe("invoice transfer status polling", () => {
  it("checks immediately and every five seconds without generating another QR", async () => {
    const test = harness();
    expect(test.query).toHaveBeenCalledExactlyOnceWith({ invoiceId: "invoice-test" });
    await vi.advanceTimersByTimeAsync(4999);
    expect(test.query).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(test.query).toHaveBeenCalledTimes(2);
    expect(test.onProgress).toHaveBeenLastCalledWith(status().data);
    test.stop();
  });

  it("never overlaps a slow status request", async () => {
    let resolve!: (value: ReturnType<typeof status>) => void;
    const query = vi.fn().mockImplementation(() => new Promise<ReturnType<typeof status>>((done) => { resolve = done; }));
    const test = harness(query);
    await vi.advanceTimersByTimeAsync(30000);
    test.visibility.dispatchEvent(new Event("visibilitychange"));
    expect(query).toHaveBeenCalledTimes(1);
    resolve(status());
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(query).toHaveBeenCalledTimes(2);
    test.stop();
  });

  it("does not query a hidden tab and resumes when visible", async () => {
    const test = harness(undefined, true);
    await vi.advanceTimersByTimeAsync(30000);
    expect(test.query).not.toHaveBeenCalled();
    test.visibility.hidden = false;
    test.visibility.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(test.query).toHaveBeenCalledTimes(1);
    test.visibility.hidden = true;
    test.visibility.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(30000);
    expect(test.query).toHaveBeenCalledTimes(1);
    test.visibility.hidden = false;
    test.visibility.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(test.query).toHaveBeenCalledTimes(2);
    test.stop();
  });

  it("ignores a late response after closing and removes the visibility listener", async () => {
    let resolve!: (value: ReturnType<typeof status>) => void;
    const query = vi.fn().mockImplementation(() => new Promise<ReturnType<typeof status>>((done) => { resolve = done; }));
    const test = harness(query);
    test.stop();
    resolve(status({ status: "POSTED", paidAmount: "10000000", remaining: "0" }));
    await vi.advanceTimersByTimeAsync(30000);
    test.visibility.dispatchEvent(new Event("visibilitychange"));
    expect(query).toHaveBeenCalledTimes(1);
    expect(test.onProgress).not.toHaveBeenCalled();
    expect(test.onError).not.toHaveBeenCalled();
  });

  it.each([
    { status: "POSTED" as const, paidAmount: "10000000", remaining: "0" },
    { status: "DRAFT" as const },
    { status: "POSTED" as const, remaining: "0" },
  ])("stops on settled or invalidated invoices: %j", async (value) => {
    const test = harness(vi.fn().mockResolvedValue(status(value)));
    await vi.advanceTimersByTimeAsync(30000);
    test.visibility.dispatchEvent(new Event("visibilitychange"));
    expect(test.query).toHaveBeenCalledTimes(1);
    test.stop();
  });

  it("keeps following partial payments until fully paid", async () => {
    const query = vi.fn().mockResolvedValueOnce(status({ status: "POSTED", paidAmount: "6000000", remaining: "4000000" })).mockResolvedValue(status({ status: "POSTED", paidAmount: "10000000", remaining: "0" }));
    const test = harness(query);
    await vi.advanceTimersByTimeAsync(30000);
    expect(query).toHaveBeenCalledTimes(2);
    expect(test.onProgress).toHaveBeenNthCalledWith(1, expect.objectContaining({ status: "POSTED", remaining: "4000000" }));
    expect(test.onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ status: "POSTED", remaining: "0" }));
    test.stop();
  });

  it("pauses after three consecutive server errors, including visibility changes", async () => {
    const query = vi.fn().mockResolvedValue({ success: false, error: "Bạn không còn quyền xem tài chính" });
    const test = harness(query);
    await vi.advanceTimersByTimeAsync(60000);
    expect(query).toHaveBeenCalledTimes(3);
    expect(test.onError).toHaveBeenLastCalledWith("Bạn không còn quyền xem tài chính", true);
    test.visibility.dispatchEvent(new Event("visibilitychange"));
    expect(query).toHaveBeenCalledTimes(3);
    expect(test.onProgress).not.toHaveBeenCalled();
    test.stop();
  });

  it("resets the consecutive failure count after a successful status read", async () => {
    const query = vi.fn().mockRejectedValueOnce(new Error("Mất kết nối")).mockRejectedValueOnce(new Error("Mất kết nối")).mockResolvedValueOnce(status()).mockRejectedValue(new Error("Mất kết nối"));
    const test = harness(query);
    await vi.advanceTimersByTimeAsync(60000);
    expect(query).toHaveBeenCalledTimes(6);
    expect(test.onProgress).toHaveBeenCalledTimes(1);
    expect(test.onError).toHaveBeenCalledWith(null, false);
    expect(test.onError).toHaveBeenLastCalledWith("Mất kết nối", true);
    test.stop();
  });
});
