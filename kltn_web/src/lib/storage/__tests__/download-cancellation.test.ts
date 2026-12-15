import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ send: vi.fn(), destroyClient: vi.fn(), readFile: vi.fn(), access: vi.fn() }));
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class { send = mocks.send; destroy = mocks.destroyClient; },
  GetObjectCommand: class { constructor(public input: unknown) {} },
  PutObjectCommand: class { constructor(public input: unknown) {} },
  DeleteObjectCommand: class { constructor(public input: unknown) {} },
  HeadObjectCommand: class { constructor(public input: unknown) {} },
}));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: vi.fn() }));
vi.mock("node:fs/promises", () => ({ readFile: mocks.readFile, access: mocks.access,
  mkdir: vi.fn(), writeFile: vi.fn(), unlink: vi.fn() }));
import { _resetS3Client, loadFile } from "../index";

beforeEach(() => {
  vi.clearAllMocks(); _resetS3Client();
  vi.stubEnv("STORAGE_DRIVER", "s3"); vi.stubEnv("AWS_S3_BUCKET_NAME", "synthetic-test-bucket");
  vi.stubEnv("AWS_ACCESS_KEY_ID", "synthetic-key"); vi.stubEnv("AWS_SECRET_ACCESS_KEY", "synthetic-secret");
});
afterEach(() => { _resetS3Client(); vi.unstubAllEnvs(); });

describe("actual storage download cancellation", () => {
  it("rejects an already-aborted operation without touching S3 or disk", async () => {
    const cancellation = new AbortController(); cancellation.abort();
    await expect(loadFile("owned/file.txt", { signal: cancellation.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.access).not.toHaveBeenCalled(); expect(mocks.readFile).not.toHaveBeenCalled();
  });

  it("propagates abortSignal to AWS send and never attempts a local fallback after abort", async () => {
    const cancellation = new AbortController();
    mocks.send.mockImplementationOnce(async (_command, options: { abortSignal: AbortSignal }) => {
      expect(options.abortSignal).toBe(cancellation.signal);
      return new Promise((_resolve, reject) => {
        options.abortSignal.addEventListener("abort", () => reject(options.abortSignal.reason), { once: true });
      });
    });
    const downloading = loadFile("owned/file.txt", { signal: cancellation.signal });
    const rejected = expect(downloading).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    cancellation.abort(); await rejected;
    expect(mocks.access).not.toHaveBeenCalled(); expect(mocks.readFile).not.toHaveBeenCalled();
  });

  it("destroys a Node S3 body while transformToByteArray is consuming it", async () => {
    const cancellation = new AbortController(); const destroy = vi.fn();
    const transformToByteArray = vi.fn(async () => new Promise<Uint8Array>(() => undefined));
    mocks.send.mockResolvedValueOnce({ Body: { destroy, transformToByteArray } });
    const downloading = loadFile("owned/file.txt", { signal: cancellation.signal });
    const rejected = expect(downloading).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(transformToByteArray).toHaveBeenCalledOnce());
    cancellation.abort(); await rejected;
    expect(destroy).toHaveBeenCalledOnce(); expect(mocks.access).not.toHaveBeenCalled(); expect(mocks.readFile).not.toHaveBeenCalled();
  });

  it("cancels the owned Web reader even though it is locked during download", async () => {
    const cancellation = new AbortController(); const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([1, 2])); }, cancel });
    mocks.send.mockResolvedValueOnce({ Body: body });
    const downloading = loadFile("owned/file.txt", { signal: cancellation.signal });
    const rejected = expect(downloading).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(body.locked).toBe(true));
    cancellation.abort(); await rejected;
    expect(cancel).toHaveBeenCalledOnce(); expect(mocks.access).not.toHaveBeenCalled();
  });

  it("forwards the signal to fs.readFile for local storage", async () => {
    vi.stubEnv("STORAGE_DRIVER", "local"); const cancellation = new AbortController();
    mocks.readFile.mockImplementationOnce(async (_path, options: { signal: AbortSignal }) => {
      expect(options.signal).toBe(cancellation.signal);
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
      });
    });
    const downloading = loadFile("owned/file.txt", { signal: cancellation.signal });
    const rejected = expect(downloading).rejects.toMatchObject({ name: "AbortError" });
    cancellation.abort(); await rejected;
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("preserves legacy local fallback for a genuine missing S3 file with the same signal", async () => {
    const cancellation = new AbortController();
    mocks.send.mockRejectedValueOnce(new Error("NoSuchKey"));
    mocks.access.mockResolvedValueOnce(undefined); mocks.readFile.mockResolvedValueOnce(Buffer.from("Legacy local file"));
    expect((await loadFile("owned/legacy.txt", { signal: cancellation.signal })).toString()).toBe("Legacy local file");
    expect(mocks.readFile).toHaveBeenCalledWith(expect.any(String), { signal: cancellation.signal });
  });
});
