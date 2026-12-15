import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockFork = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("node:child_process", () => ({ spawn: mockFork, execFile: vi.fn() }));
vi.mock("node:fs/promises", () => ({
  mkdtemp: vi.fn(async () => {
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    return path.join(tmpdir(), "ai-document-mocked");
  }), rm: vi.fn(async () => {}), readFile: vi.fn(),
}));
import { aiDocumentWorkerEnvironment, runAiDocumentWorker, AI_DOCUMENT_WORKER_LIMITS } from "../document-worker";
import { rm } from "node:fs/promises";

function childProcess() {
  const child = new EventEmitter() as EventEmitter & { kill: ReturnType<typeof vi.fn>; send: ReturnType<typeof vi.fn> };
  child.kill = vi.fn(() => { queueMicrotask(() => child.emit("exit", null, "SIGKILL")); return true; });
  child.send = vi.fn((_message, callback) => callback(null));
  mockFork.mockReturnValueOnce(child);
  return child;
}
const metadata = { name: "a.txt", size: 1, format: "txt" as const, warnings: [] };

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("disposable parser worker controls", () => {
  it("passes no application credentials, node injection flags or PATH to child", () => {
    expect(aiDocumentWorkerEnvironment({ NODE_ENV: "test", DATABASE_URL: "secret", API_KEY: "secret", NODE_OPTIONS: "--require bad", PATH: "unsafe", TEMP: "temporary", SystemRoot: "windows" })).toEqual({ NODE_ENV: "production", TZ: "UTC", TEMP: "temporary", SystemRoot: "windows" });
  });
  it("validates IPC output, kills process, waits for exit before returning", async () => {
    const child = childProcess();
    const promise = runAiDocumentWorker(Buffer.from("A"), metadata);
    await vi.waitFor(() => expect(child.send).toHaveBeenCalled());
    child.emit("message", { type: "result", document: { ...metadata, text: "A" } });
    await expect(promise).resolves.toMatchObject({ text: "A" });
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    expect(mockFork.mock.calls[0][2]).toMatchObject({ windowsHide: true, serialization: "advanced" });
    expect(mockFork.mock.calls[0][1][0]).toBe("--max-old-space-size=256");
  });
  it("rejects malformed or mismatched IPC results", async () => {
    for (const message of [{ type: "anything" }, { type: "result", document: { ...metadata, name: "other.txt", text: "A" } }]) {
      const child = childProcess(); const promise = runAiDocumentWorker(Buffer.from("A"), metadata);
      await vi.waitFor(() => expect(child.send).toHaveBeenCalled());
      child.emit("message", message);
      await expect(promise).rejects.toMatchObject({ code: "DOCUMENT_WORKER_PROTOCOL" });
    }
  });
  it("terminates on cancellation and releases admission", async () => {
    const child = childProcess(); const controller = new AbortController();
    const promise = runAiDocumentWorker(Buffer.from("A"), metadata, { signal: controller.signal });
    await vi.waitFor(() => expect(child.send).toHaveBeenCalled());
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    expect(rm).toHaveBeenCalledWith(expect.stringContaining("ai-document-mocked"), { recursive: true, force: true });
  });
  it("rejects immediately when already canceled without starting a child", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(runAiDocumentWorker(Buffer.from("A"), metadata, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(mockFork).not.toHaveBeenCalled();
  });
  it("bounds active jobs and rejects excess uploads without a queue", async () => {
    const first = childProcess(); const one = runAiDocumentWorker(Buffer.from("A"), metadata);
    const second = childProcess(); const two = runAiDocumentWorker(Buffer.from("A"), metadata);
    await vi.waitFor(() => expect(first.send).toHaveBeenCalled());
    await vi.waitFor(() => expect(second.send).toHaveBeenCalled());
    await expect(runAiDocumentWorker(Buffer.from("A"), metadata)).rejects.toMatchObject({ code: "DOCUMENT_BUSY", httpStatus: 429 });
    first.emit("message", { type: "result", document: { ...metadata, text: "A" } });
    second.emit("message", { type: "result", document: { ...metadata, text: "A" } });
    await Promise.all([one, two]);
  });
  it("kills when heartbeat exceeds memory threshold", async () => {
    const child = childProcess(); const promise = runAiDocumentWorker(Buffer.from("A"), metadata);
    await vi.waitFor(() => expect(child.send).toHaveBeenCalled());
    child.emit("message", { type: "memory", rss: AI_DOCUMENT_WORKER_LIMITS.rssBytes + 1 });
    await expect(promise).rejects.toMatchObject({ code: "DOCUMENT_MEMORY_LIMIT" });
  });
  it("kills the worker and cleans up when the status sink throws", async () => {
    const child = childProcess();
    const promise = runAiDocumentWorker(Buffer.from("A"), metadata, { onStatus: () => { throw new Error("closed connection"); } });
    await vi.waitFor(() => expect(child.send).toHaveBeenCalled());
    child.emit("message", { type: "status", message: "Đang OCR…" });
    await expect(promise).rejects.toMatchObject({ code: "DOCUMENT_STATUS_FAILED" });
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  });
  it("terminates on the wall-clock deadline even without worker messages", async () => {
    vi.useFakeTimers();
    const child = childProcess(); const promise = runAiDocumentWorker(Buffer.from("A"), metadata);
    await vi.waitFor(() => expect(child.send).toHaveBeenCalled());
    // Consume rejection before advancing timers to avoid an unhandled-rejection race.
    const assertion = expect(promise).rejects.toMatchObject({ code: "DOCUMENT_TIMEOUT", httpStatus: 408 });
    await vi.advanceTimersByTimeAsync(AI_DOCUMENT_WORKER_LIMITS.timeoutMs);
    await assertion;
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  });
});
