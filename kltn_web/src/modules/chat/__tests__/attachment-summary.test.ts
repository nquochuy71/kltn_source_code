import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ loadFile: vi.fn() }));
vi.mock("../service", () => ({ getChatAttachmentForDownload: vi.fn() }));
vi.mock("@/modules/ai/permissions", () => ({ buildAiAccessContext: vi.fn() }));
vi.mock("@/modules/ai/provider", () => ({ getConfiguredAiProvider: vi.fn() }));
vi.mock("@/modules/ai/request-analysis", () => ({ analyzeAiRequest: vi.fn() }));
vi.mock("@/modules/ai/document-summary", () => ({ summarizeAiDocument: vi.fn() }));
import { summarizeChatAttachment, ChatAttachmentSummaryRequestSchema } from "../attachment-summary";
import { getChatAttachmentForDownload } from "../service";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { getConfiguredAiProvider, type AiProvider } from "@/modules/ai/provider";
import { analyzeAiRequest } from "@/modules/ai/request-analysis";
import { summarizeAiDocument } from "@/modules/ai/document-summary";
import { loadFile } from "@/lib/storage";
import { audit } from "@/lib/audit";
import { ForbiddenError, NotFoundError } from "@/lib/errors";

const actor = { userId: "u1", role: "CEO" as const, roles: ["CEO"] };
const provider: AiProvider = { name: "ollama", model: "demo", supportsFunctionCalling: true, generate: vi.fn(), continueWithFunctionResults: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(buildAiAccessContext).mockResolvedValue({ userId: "u1", role: "CEO", permissions: new Set(), allowedDomains: new Set(["knowledge", "system"]) });
  vi.mocked(getChatAttachmentForDownload).mockResolvedValue({ originalName: "contract.txt", size: 100, contentType: "text/plain", storageKey: "chat/owned/file.txt" });
  vi.mocked(loadFile).mockResolvedValue(Buffer.from("Hợp đồng dịch vụ kế toán. 1.000.000 đồng."));
  vi.mocked(getConfiguredAiProvider).mockResolvedValue(provider);
  vi.mocked(analyzeAiRequest).mockResolvedValue({ scope: "in_scope", intent: "document", domains: ["knowledge"], resource: null, guideId: null, clarification: null, referenceMessageId: null, resolvedQuery: "Tóm tắt" });
  vi.mocked(summarizeAiDocument).mockResolvedValue("Bản tóm tắt riêng tư.");
});
describe("internal attachment summaries", () => {
  it("requires live AI permission before even looking up/loading the file", async () => {
    vi.mocked(buildAiAccessContext).mockRejectedValue(new ForbiddenError("Không có quyền AI"));
    await expect(summarizeChatAttachment(actor, "file", {})).rejects.toMatchObject({ httpStatus: 403 });
    expect(getChatAttachmentForDownload).not.toHaveBeenCalled(); expect(loadFile).not.toHaveBeenCalled();
  });
  it("does not grant a CEO access to another conversation's attachment", async () => {
    vi.mocked(getChatAttachmentForDownload).mockRejectedValue(new NotFoundError());
    await expect(summarizeChatAttachment(actor, "foreign-file", {})).rejects.toMatchObject({ httpStatus: 404 });
    expect(getChatAttachmentForDownload).toHaveBeenCalledWith("u1", "foreign-file");
    expect(loadFile).not.toHaveBeenCalled(); expect(getConfiguredAiProvider).not.toHaveBeenCalled();
  });
  it("loads only the authorized storage key, returns private output and audits its request", async () => {
    const response = await summarizeChatAttachment(actor, "file", {});
    expect(loadFile).toHaveBeenCalledWith("chat/owned/file.txt", { signal: expect.any(AbortSignal) });
    expect(response.answer).toBe("Bản tóm tắt riêng tư.");
    expect(response.document).not.toHaveProperty("text"); expect(response).not.toHaveProperty("storageKey");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "chat.attachment.summarized", entityId: "file" }));
  });
  it("rejects outside-scope documents without summarizing or recording success", async () => {
    vi.mocked(analyzeAiRequest).mockResolvedValue({ scope: "out_of_scope", intent: "explain", domains: [], resource: null, resolvedQuery: "Weather", referenceMessageId: null, guideId: null, clarification: null });
    await expect(summarizeChatAttachment(actor, "file", {})).rejects.toThrow("AI_DOCUMENT_OUT_OF_SCOPE");
    expect(summarizeAiDocument).not.toHaveBeenCalled(); expect(audit).not.toHaveBeenCalled();
  });
  it("refuses offline/unconfigured AI without loading the document", async () => {
    vi.mocked(getConfiguredAiProvider).mockResolvedValue(null);
    await expect(summarizeChatAttachment(actor, "file", {})).rejects.toThrow("Chưa cấu hình");
    expect(loadFile).not.toHaveBeenCalled(); expect(audit).not.toHaveBeenCalled();
  });
  it("cannot accept a client-supplied path or raw document as an ACL bypass", () => {
    expect(ChatAttachmentSummaryRequestSchema.safeParse({ storageKey: "other/file", text: "fake" }).success).toBe(false);
  });
  it.each(["permission", "membership"])("does not return the answer if %s was revoked during model processing", async (revocation) => {
    vi.mocked(summarizeAiDocument).mockImplementationOnce(async () => {
      if (revocation === "permission") vi.mocked(buildAiAccessContext).mockRejectedValueOnce(new ForbiddenError("Đã thu hồi quyền AI"));
      else vi.mocked(getChatAttachmentForDownload).mockRejectedValueOnce(new NotFoundError());
      return "Private result must not escape";
    });
    await expect(summarizeChatAttachment(actor, "file", {})).rejects.toMatchObject({ httpStatus: revocation === "permission" ? 403 : 404 });
    expect(audit).not.toHaveBeenCalled();
  });
  it("does not return or record success for a cancelled model call", async () => {
    const cancellation = new AbortController();
    vi.mocked(summarizeAiDocument).mockImplementationOnce(async (_provider, _document, _question, _usage, _status, signal) => {
      expect(signal).toBeInstanceOf(AbortSignal); cancellation.abort(); return "Partial";
    });
    await expect(summarizeChatAttachment(actor, "file", {}, { signal: cancellation.signal })).rejects.toThrow("AI_CANCELLED");
    expect(audit).not.toHaveBeenCalled();
  });
});
