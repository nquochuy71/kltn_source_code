import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn() }));
vi.mock("../permissions", () => ({ buildAiAccessContext: vi.fn() }));
vi.mock("../chat-controller", () => ({ handleAiChat: vi.fn() }));
import { readAiDocumentForm } from "../document-upload";
import { AI_DOCUMENT_MAX_BYTES } from "../document-schema";
import { POST } from "@/app/api/ai/documents/summarize/route";
import { getActor } from "@/lib/actor";
import { buildAiAccessContext } from "../permissions";
import { handleAiChat } from "../chat-controller";
import { ForbiddenError } from "@/lib/errors";

function upload(count = 1, message = "Tóm tắt file") {
  const form = new FormData();
  for (let index = 0; index < count; index++) form.append("file", new File(["Hợp đồng dịch vụ kế toán"], `demo-${index}.txt`));
  form.append("message", message); form.append("provider", "OLLAMA"); form.append("conversationId", "owned");
  return new Request("http://localhost/api/ai/documents/summarize", { method: "POST", body: form });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActor).mockResolvedValue({ userId: "u1", role: "CEO", roles: ["CEO"] });
  vi.mocked(buildAiAccessContext).mockResolvedValue({ userId: "u1", role: "CEO", permissions: new Set(), allowedDomains: new Set(["system", "knowledge"]) });
  vi.mocked(handleAiChat).mockResolvedValue({ requestId: "req", conversationId: "owned", answer: "Tóm tắt", domain: "knowledge", intent: "DOCUMENT_SUMMARY", status: "answered", sources: [], artifacts: [], charts: [], confirmations: [] });
});
afterEach(() => vi.restoreAllMocks());
describe("bounded multipart upload and API boundary", () => {
  it("reads a real multipart File without trusting MIME for extraction", async () => {
    const form = await readAiDocumentForm(upload());
    expect(form.get("file")).toBeInstanceOf(File); expect(form.get("provider")).toBe("OLLAMA");
  });
  it("rejects declared oversized, missing or non-multipart bodies", async () => {
    await expect(readAiDocumentForm(new Request("http://localhost", { method: "POST", headers: { "content-length": String(AI_DOCUMENT_MAX_BYTES + 100_000) }, body: "a" }))).rejects.toMatchObject({ httpStatus: 413 });
    await expect(readAiDocumentForm(new Request("http://localhost"))).rejects.toMatchObject({ httpStatus: 422 });
    await expect(readAiDocumentForm(new Request("http://localhost", { method: "POST", body: "plain text" }))).rejects.toMatchObject({ httpStatus: 422 });
  });
  it("caps the actual stream even when Content-Length is absent", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(AI_DOCUMENT_MAX_BYTES + 65_537)); }, cancel });
    const request = new Request("http://localhost", { method: "POST", body, headers: { "content-type": "multipart/form-data; boundary=x" }, duplex: "half" } as RequestInit);
    await expect(readAiDocumentForm(request)).rejects.toMatchObject({ httpStatus: 413 });
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("cancels a stalled multipart read when the caller aborts", async () => {
    const controller = new AbortController();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const request = new Request("http://localhost", { method: "POST", body,
      headers: { "content-type": "multipart/form-data; boundary=x" }, signal: controller.signal,
      duplex: "half" } as RequestInit);
    const pending = readAiDocumentForm(request);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "AI_CANCELLED", httpStatus: 499 });
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("bounds slow uploads independently of the model timeout", async () => {
    const timeout = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    const cancel = vi.fn();
    const request = new Request("http://localhost", { method: "POST",
      body: new ReadableStream<Uint8Array>({ cancel }),
      headers: { "content-type": "multipart/form-data; boundary=x" }, duplex: "half" } as RequestInit);
    const pending = readAiDocumentForm(request);
    timeout.abort(new DOMException("Timed out", "TimeoutError"));
    await expect(pending).rejects.toMatchObject({ code: "AI_UPLOAD_TIMEOUT", httpStatus: 408 });
    expect(cancel).toHaveBeenCalledOnce();
    expect(AbortSignal.timeout).toHaveBeenCalledWith(60_000);
  });
  it("requires authentication and live AI rights before consuming uploads", async () => {
    vi.mocked(getActor).mockResolvedValue(null);
    expect((await POST(upload())).status).toBe(401);
    vi.mocked(getActor).mockResolvedValue({ userId: "u1", role: "CEO", roles: ["CEO"] });
    vi.mocked(buildAiAccessContext).mockRejectedValue(new ForbiddenError());
    expect((await POST(upload())).status).toBe(403); expect(handleAiChat).not.toHaveBeenCalled();
  });
  it("validates one file and disallows slash modes in file requests", async () => {
    expect((await POST(upload(0))).status).toBe(422);
    expect((await POST(upload(2))).status).toBe(422);
    expect((await POST(upload(1, "/dashboard create"))).status).toBe(422);
    expect(handleAiChat).not.toHaveBeenCalled();
  });
  it("passes a server extraction callback to the quota-controlled controller and returns NDJSON", async () => {
    const response = await POST(upload());
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    const data = await response.text(); expect(data).toContain('"type":"done"');
    const [actor, input, dependencies] = vi.mocked(handleAiChat).mock.calls[0];
    expect(actor.userId).toBe("u1"); expect(input.provider).toBe("OLLAMA"); expect(input.conversationId).toBe("owned");
    expect(dependencies?.document).toBeUndefined();
    const document = await dependencies!.loadDocument!();
    expect(document.text).toContain("Hợp đồng");
  });
});
