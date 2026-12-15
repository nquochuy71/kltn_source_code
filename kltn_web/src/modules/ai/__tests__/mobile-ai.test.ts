import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { aiMessage: { findMany: vi.fn(), findFirst: vi.fn() }, aiExportFile: { findFirst: vi.fn() } } }));
vi.mock("@/lib/storage", () => ({ loadFile: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/mobile-auth", async original => ({ ...await original<typeof import("@/lib/mobile-auth")>(), getMobileAuthUser: vi.fn() }));
vi.mock("../permissions", async original => ({ ...await original<typeof import("../permissions")>(), buildAiAccessContext: vi.fn() }));
vi.mock("../history", () => ({ listAiConversations: vi.fn(), getAiConversation: vi.fn(), deleteAiConversation: vi.fn(), resolveAiConversation: vi.fn() }));
vi.mock("../chat-controller", () => ({ handleAiChat: vi.fn() }));
vi.mock("../settings", () => ({ getEnabledAiChatProviders: vi.fn() }));

import { prisma } from "@/lib/db";
import { loadFile } from "@/lib/storage";
import { getMobileAuthUser } from "@/lib/mobile-auth";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { buildAiAccessContext, type AiAccessContext } from "../permissions";
import { listAiConversations, getAiConversation, deleteAiConversation, resolveAiConversation } from "../history";
import { handleAiChat } from "../chat-controller";
import { getEnabledAiChatProviders } from "../settings";
import { mobileAiRecordLinks } from "../mobile-service";
import type { AiChatResponse } from "../schema";
import { GET as providers } from "@/app/api/mobile/ai/providers/route";
import { GET as conversations, POST as create } from "@/app/api/mobile/ai/conversations/route";
import { GET as conversation, DELETE as remove } from "@/app/api/mobile/ai/conversations/[id]/route";
import { POST as chat } from "@/app/api/mobile/ai/chat/route";
import { GET as download } from "@/app/api/mobile/ai/exports/[id]/route";

const access: AiAccessContext = { userId: "owner", role: "HR", permissions: new Set(["ai.chat", "ai.hr", "hr.view", "hr.attendance"]), allowedDomains: new Set(["system", "knowledge", "hr"]) };
const request = (body?: unknown, signal?: AbortSignal) => new Request("http://localhost/api/mobile/ai", body === undefined ? { signal } : { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const context = { params: Promise.resolve({ id: "thread-1" }) };
const answer: AiChatResponse = { requestId: "r1", conversationId: "thread-1", answer: "Demo answer", domain: "hr", intent: "DATA_QUERY", status: "answered", sources: [], confirmations: [], artifacts: [{ id: "export-1", name: "report.pdf", format: "pdf", size: 12, downloadUrl: "/api/ai/exports/export-1" }], charts: [] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getMobileAuthUser).mockResolvedValue({ id: "owner", role: "HR" } as never);
  vi.mocked(buildAiAccessContext).mockResolvedValue(access);
  vi.mocked(getEnabledAiChatProviders).mockResolvedValue({ defaultProvider: "OLLAMA", providers: [] });
  vi.mocked(prisma.aiMessage.findMany).mockResolvedValue([]);
  vi.mocked(prisma.aiMessage.findFirst).mockResolvedValue(null);
  vi.mocked(handleAiChat).mockResolvedValue(answer);
});

describe("Mobile AI adapters", () => {
  it("requires Bearer authentication and current AI permission before using any handler", async () => {
    vi.mocked(getMobileAuthUser).mockResolvedValue(null);
    expect((await providers(request())).status).toBe(401);
    expect(handleAiChat).not.toHaveBeenCalled();
    vi.mocked(getMobileAuthUser).mockResolvedValue({ id: "owner", role: "HR" } as never);
    vi.mocked(buildAiAccessContext).mockRejectedValue(new ForbiddenError("AI disabled"));
    expect((await conversations(request())).status).toBe(403);
    expect(listAiConversations).not.toHaveBeenCalled();
  });
  it("returns only enabled providers without exposing keys or allowing public cache", async () => {
    const response = await providers(request());
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await response.json()).data).toEqual({ defaultProvider: "OLLAMA", providers: [] });
  });
  it("creates a private conversation before sending, rejects invalid input, and lists only the owner's history", async () => {
    vi.mocked(resolveAiConversation).mockResolvedValue({ id: "thread-1", title: "Demo" });
    expect((await create(request({ message: "Hello" }))).status).toBe(201);
    expect(resolveAiConversation).toHaveBeenCalledWith("owner", undefined, "Hello");
    expect((await create(request({ message: "Hello", userId: "someone-else" }))).status).toBe(422);
    expect((await create(request({ message: "" }))).status).toBe(422);
    vi.mocked(listAiConversations).mockResolvedValue([]);
    expect((await conversations(request())).status).toBe(200);
    expect(listAiConversations).toHaveBeenCalledWith("owner");
  });
  it("uses the shared controller with a server-owned read-only flag and the actual request signal", async () => {
    const controller = new AbortController();
    const req = request({ message: "Show my attendance", conversationId: "thread-1", provider: "OLLAMA" }, controller.signal);
    const response = await chat(req);
    expect(handleAiChat).toHaveBeenCalledWith({ userId: "owner", role: "HR", roles: ["HR"] }, expect.objectContaining({ conversationId: "thread-1" }), { readOnly: true, signal: req.signal });
    const data = (await response.json()).data;
    expect(data.content).toBe("Demo answer"); expect(data.artifacts[0].downloadUrl).toBeUndefined(); expect(data.confirmations).toEqual([]);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it.each([{ message: "Hello" }, { message: "Hello", conversationId: "c", readOnly: false }, { message: "Hello", conversationId: "c", userId: "foreign" }, { message: "Hello", conversationId: "c", provider: "invented" }, { message: "x".repeat(2001), conversationId: "c" }])("rejects forged chat fields and invalid payloads %#", async body => {
    expect((await chat(request(body))).status).toBe(422); expect(handleAiChat).not.toHaveBeenCalled();
  });
  it("propagates cancellation and deadline errors without converting them into generic success", async () => {
    vi.mocked(handleAiChat).mockRejectedValueOnce(new AppError("AI_CANCELLED", "Stopped", 499));
    expect((await chat(request({ message: "Hello", conversationId: "thread-1" }))).status).toBe(499);
    vi.mocked(handleAiChat).mockRejectedValueOnce(new AppError("AI_OPERATION_TIMEOUT", "Timeout", 504));
    expect((await chat(request({ message: "Hello", conversationId: "thread-1" }))).status).toBe(504);
  });
  it("checks the owner on history reads/deletion and never replays web mutation controls", async () => {
    vi.mocked(getAiConversation).mockResolvedValue({ id: "thread-1", title: "Demo", messages: [{ id: "m1", role: "assistant", content: "Saved answer", domain: "hr", status: "answered", createdAt: "2026-11-05T00:00:00Z", sources: [], charts: [], artifacts: answer.artifacts, confirmations: [{ id: "mutation", resource: "dashboard", action: "create", summary: "Web action", status: "pending", expiresAt: "2026-11-05T00:00:00Z" }] }] });
    const response = await conversation(request(), context);
    expect(response.status).toBe(200); expect(getAiConversation).toHaveBeenCalledWith("owner", "thread-1");
    const data = (await response.json()).data;
    expect(data.messages[0].confirmations).toEqual([]); expect(data.messages[0].artifacts[0].downloadUrl).toBeUndefined();
    expect((await remove(request(), context)).status).toBe(200); expect(deleteAiConversation).toHaveBeenCalledWith("owner", "thread-1");
    vi.mocked(getAiConversation).mockRejectedValueOnce(new NotFoundError());
    expect((await conversation(request(), context)).status).toBe(404);
  });
  it("builds native links only from grounded records within currently allowed domains", () => {
    const data = { resource: "employee", total: 1, rowCount: 1, results: [{ id: "person-1", name: "Demo" }, { id: "http://evil", name: "Invalid" }] };
    expect(mobileAiRecordLinks(data, access)).toEqual([{ label: "Demo", href: "/employees/person-1" }]);
    expect(mobileAiRecordLinks({ ...data, resource: "customer" }, access)).toEqual([]);
    expect(mobileAiRecordLinks({ ...data, results: [null, "text"] }, access)).toEqual([]);
  });
  it("downloads owner files through Bearer auth, rechecks current permissions and returns base64 without storage keys", async () => {
    vi.mocked(prisma.aiExportFile.findFirst).mockResolvedValue({ id: "export-1", originalName: "report.pdf", resource: "attendance", format: "pdf", contentType: "application/pdf", storageKey: "private/key" } as never);
    vi.mocked(loadFile).mockResolvedValue(Buffer.from("%PDF bytes"));
    const response = await download(request(), { params: Promise.resolve({ id: "export-1" }) });
    expect(response.status).toBe(200); expect((await response.json()).data).toEqual({ name: "report.pdf", contentType: "application/pdf", base64: Buffer.from("%PDF bytes").toString("base64") });
    expect(prisma.aiExportFile.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "export-1", userId: "owner", conversation: { deletedAt: null } } }));
    vi.mocked(loadFile).mockClear();
    vi.mocked(buildAiAccessContext).mockResolvedValue({ ...access, permissions: new Set(), allowedDomains: new Set(["system", "knowledge"]) });
    expect((await download(request(), context)).status).toBe(403); expect(loadFile).not.toHaveBeenCalled();
    vi.mocked(prisma.aiExportFile.findFirst).mockResolvedValue(null);
    expect((await download(request(), context)).status).toBe(404);
  });
});
