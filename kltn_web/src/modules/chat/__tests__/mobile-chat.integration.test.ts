import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/modules/google/settings", async importOriginal => ({
  ...await importOriginal<typeof import("@/modules/google/settings")>(),
  getGoogleOAuthCredentials: vi.fn().mockResolvedValue({ clientId: "fixture-client", clientSecret: "fixture-secret", workspaceDomain: "" }),
}));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});
import { prisma } from "@/lib/db";
import { revokeMobileSession, signMobileTokens } from "@/lib/mobile-auth";
import { GET as search } from "@/app/api/mobile/chat/users/route";
import { GET as conversations, OPTIONS } from "@/app/api/mobile/chat/conversations/route";
import { POST as open } from "@/app/api/mobile/chat/conversations/direct/route";
import { GET as detail } from "@/app/api/mobile/chat/conversations/[id]/route";
import { GET as messages, POST as send } from "@/app/api/mobile/chat/conversations/[id]/messages/route";
import { GET as attachment } from "@/app/api/mobile/chat/attachments/[id]/route";
import { GET as attachments, OPTIONS as attachmentOptions } from "@/app/api/mobile/chat/conversations/[id]/attachments/route";
import { POST as meet } from "@/app/api/mobile/chat/conversations/[id]/meet/route";
import { GET as unread } from "@/app/api/mobile/chat/unread/route";
import { POST as read } from "@/app/api/mobile/chat/conversations/[id]/read/route";
import { deleteFile, fileExists } from "@/lib/storage";
import { MAX_FILE_SIZE_BYTES, MAX_FILES_PER_BATCH } from "@/lib/storage/constants";
import { encryptGoogleSecret } from "@/modules/google/crypto";
import { listChatMessages } from "../service";
import { POST as connectGoogle } from "@/app/api/mobile/integrations/google/connect/route";
import { GET as googleStatus } from "@/app/api/mobile/integrations/google/status/route";
import { GET as googleCallback } from "@/app/api/mobile/integrations/google/callback/route";
import { decryptGoogleSecret } from "@/modules/google/crypto";
import { createPkceChallenge } from "@/modules/google/oauth";

const testUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const users: string[] = [], conversationIds: string[] = [];
let ids: string[], tokens: Awaited<ReturnType<typeof signMobileTokens>>[];
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (path: string, user = 0, body?: unknown) => new Request("http://localhost/api/mobile/chat/" + path, {
  method: body === undefined ? "GET" : "POST",
  headers: { authorization: "Bearer " + tokens[user].accessToken, "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});
function uploadRequest(files: { name: string; type: string; content: string }[], user = 0, content = "") {
  const form = new FormData(); form.append("content", content);
  for (const file of files) form.append("files", new Blob([file.content], { type: file.type }), file.name);
  return new Request("http://localhost/api/mobile/chat/messages", { method: "POST", body: form,
    headers: { authorization: "Bearer " + tokens[user].accessToken } });
}
async function direct(from = 0, to = 1) {
  const response = await open(request("conversations/direct", from, { recipientId: ids[to] }));
  const json = await response.json();
  expect(response.status).toBe(200);
  conversationIds.push(json.data.id);
  return json.data;
}

describe.skipIf(!testUrl)("mobile chat with real PostgreSQL and Bearer sessions", () => {
  beforeAll(() => {
    if (!testUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(testUrl).pathname)) throw new Error("Use an isolated kltn_mb_auth_* test database");
    if (process.env.STORAGE_DRIVER !== "local" || !process.env.STORAGE_LOCAL_DIR?.includes("kltn-mobile-chat-20261022")) throw new Error("Use isolated chat fixture storage");
    vi.stubEnv("MOBILE_JWT_SECRET", "mobile-chat-test-secret-" + randomUUID());
    vi.stubEnv("GOOGLE_OAUTH_ENCRYPTION_KEY", Buffer.alloc(32, 8).toString("base64"));
    vi.stubEnv("GOOGLE_MOBILE_PUBLIC_ORIGIN", "https://oauth.example.invalid");
  });
  beforeEach(async () => {
    ids = Array.from({ length: 4 }, () => "mb-chat-" + randomUUID());
    await prisma.user.createMany({ data: ids.map(id => ({ id, name: id, email: id + "@example.invalid",
      role: "ACCOUNTANT", passwordHash: "not-a-login-hash", active: true })) });
    users.push(...ids);
    tokens = await Promise.all(ids.map(id => signMobileTokens({ id, email: id + "@example.invalid", role: "ACCOUNTANT" })));
    await prisma.user.update({ where: { id: ids[3] }, data: { active: false } });
  });
  afterAll(async () => {
    if (!testUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(testUrl).pathname)) return;
    const stored = await prisma.chatAttachment.findMany({ where: { message: { conversationId: { in: conversationIds } } }, select: { storageKey: true } });
    await Promise.all(stored.map(file => deleteFile(file.storageKey)));
    await prisma.auditLog.deleteMany({ where: { entityType: "ChatConversation", entityId: { in: conversationIds } } });
    await prisma.chatConversation.deleteMany({ where: { id: { in: conversationIds } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect(); vi.unstubAllEnvs();
  });

  it("requires Bearer sessions, rejects disabled/revoked users, and supports preflight", async () => {
    expect((await conversations(new Request("http://localhost/api/mobile/chat/conversations"))).status).toBe(401);
    expect((await conversations(request("conversations", 3))).status).toBe(401);
    await revokeMobileSession(tokens[0].refreshToken);
    const response = await conversations(request("conversations"));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await OPTIONS()).headers.get("access-control-allow-headers")).toContain("Authorization");
  });

  it("validates search, pagination, malformed JSON and empty/oversized messages before writes", async () => {
    expect((await search(request("users?q=a"))).status).toBe(422);
    expect((await conversations(request("conversations?limit=51"))).status).toBe(422);
    const malformed = new Request("http://localhost/api/mobile/chat/conversations/direct", {
      method: "POST", headers: { authorization: "Bearer " + tokens[0].accessToken }, body: "{",
    });
    expect((await open(malformed)).status).toBe(422);
    const conversation = await direct();
    for (const content of ["   ", "x".repeat(2001)]) {
      expect((await send(request("messages", 0, { content }), context(conversation.id))).status).toBe(422);
    }
    expect(await prisma.chatMessage.count({ where: { conversationId: conversation.id } })).toBe(0);
  });

  it("finds only other active employees and reuses the same direct conversation concurrently", async () => {
    const searchResult = await (await search(request("users?q=" + encodeURIComponent(ids[0].slice(-12))))).json();
    expect(searchResult.data).toEqual([]);
    const result = await (await search(request("users?q=" + encodeURIComponent(ids[1].slice(-12))))).json();
    expect(result.data.map((user: { id: string }) => user.id)).toEqual([ids[1]]);
    expect(JSON.stringify(result)).not.toMatch(/passwordHash|avatarKey/);
    const disabled = await (await search(request("users?q=" + encodeURIComponent(ids[3].slice(-12))))).json();
    expect(disabled.data).toEqual([]);
    expect((await open(request("direct", 0, { recipientId: ids[0] }))).status).toBe(422);
    expect((await open(request("direct", 0, { recipientId: ids[3] }))).status).toBe(404);
    const [first, second] = await Promise.all([direct(), direct(1, 0)]);
    expect(first.id).toBe(second.id);
    expect(first.participant.id).toBe(ids[1]);
    expect(second.participant.id).toBe(ids[0]);
  });

  it("hides a conversation from outsiders for detail, history and sending", async () => {
    const conversation = await direct();
    expect((await detail(request("detail", 2), context(conversation.id))).status).toBe(404);
    expect((await messages(request("messages", 2), context(conversation.id))).status).toBe(404);
    expect((await send(request("messages", 2, { content: "unauthorized" }), context(conversation.id))).status).toBe(404);
    const page = await (await conversations(request("conversations", 2))).json();
    expect(page.data.items).toEqual([]);
    expect(await prisma.chatMessage.count({ where: { conversationId: conversation.id } })).toBe(0);
  });

  it("persists text from the authenticated sender and shares messages with the web service", async () => {
    const conversation = await direct();
    const response = await send(request("messages", 0, { content: "  Xin chào từ mobile  ", senderId: ids[2] }), context(conversation.id));
    expect(response.status).toBe(201);
    const { data } = await response.json();
    expect(data).toMatchObject({ senderId: ids[0], content: "Xin chào từ mobile", isMine: true });
    expect(data.createdAt).toBeTruthy();
    const other = await (await messages(request("messages", 1), context(conversation.id))).json();
    expect(other.data.items[0]).toMatchObject({ id: data.id, isMine: false });
    const webPage = await listChatMessages(ids[1], conversation.id, { limit: 20 });
    expect(webPage.items[0].id).toBe(data.id);
    const stored = await prisma.chatConversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(stored.lastMessageAt?.toISOString()).toBe(data.createdAt);
  });

  it("counts incoming messages across all conversations, excluding own and system messages", async () => {
    const first = await direct(), second = await direct(0, 2);
    for (let i = 0; i < 2; i++) await send(request("messages", 1, { content: "Incoming " + i }), context(first.id));
    await send(request("messages", 0, { content: "My reply" }), context(first.id));
    await send(request("messages", 2, { content: "Other conversation" }), context(second.id));
    await prisma.chatMessage.create({ data: { conversationId: first.id, type: "SYSTEM", content: "System notice" } });
    const result = await (await unread(request("unread"))).json();
    expect(result.data.unreadCount).toBe(3);
    expect(result.data.conversations).toEqual(expect.arrayContaining([
      { id: first.id, unreadCount: 2 }, { id: second.id, unreadCount: 1 },
    ]));
    expect((await (await conversations(request("conversations?limit=1"))).json()).data.items).toHaveLength(1);
    expect((await (await unread(request("unread"))).json()).data.unreadCount).toBe(3);
    await messages(request("messages"), context(first.id));
    expect((await (await unread(request("unread"))).json()).data.unreadCount).toBe(3);
  });

  it("marks only the fetched snapshot, preserves newer arrivals and never rewinds tied timestamps", async () => {
    const conversation = await direct();
    const messageIds = ["a", "b", "c"].map(suffix => conversation.id + "-" + suffix);
    const timestamp = new Date("2026-10-22T06:00:00Z");
    await prisma.chatMessage.createMany({ data: messageIds.map(id => ({ id, conversationId: conversation.id,
      senderId: ids[1], content: id, createdAt: timestamp })) });
    const first = await (await read(request("read", 0, { lastMessageId: messageIds[1] }), context(conversation.id))).json();
    expect(first.data.unreadCount).toBe(1);
    await read(request("read", 0, { lastMessageId: messageIds[0] }), context(conversation.id));
    expect((await (await unread(request("unread"))).json()).data.unreadCount).toBe(1);
    await read(request("read", 0, { lastMessageId: messageIds[2] }), context(conversation.id));
    await read(request("read", 0, { lastMessageId: messageIds[2] }), context(conversation.id));
    expect((await (await unread(request("unread"))).json()).data).toEqual({ unreadCount: 0, conversations: [] });
    const renewed = await signMobileTokens({ id: ids[0], email: ids[0] + "@example.invalid", role: "ACCOUNTANT" });
    const reloaded = await unread(new Request("http://localhost/api/mobile/chat/unread", { headers: { authorization: "Bearer " + renewed.accessToken } }));
    expect((await reloaded.json()).data.unreadCount).toBe(0);
    await send(request("messages", 1, { content: "Arrived after read" }), context(conversation.id));
    expect((await (await unread(request("unread"))).json()).data.unreadCount).toBe(1);
  });

  it("protects unread/read state with authentication, membership and message ownership validation", async () => {
    const conversation = await direct(), other = await direct(0, 2);
    const sent = await (await send(request("messages", 1, { content: "Private" }), context(conversation.id))).json();
    expect((await unread(new Request("http://localhost/api/mobile/chat/unread"))).status).toBe(401);
    expect((await read(request("read", 2, { lastMessageId: sent.data.id }), context(conversation.id))).status).toBe(404);
    expect((await read(request("read", 0, { lastMessageId: sent.data.id }), context(other.id))).status).toBe(422);
    expect((await read(request("read", 0, {}), context(conversation.id))).status).toBe(422);
    expect((await (await unread(request("unread"))).json()).data.unreadCount).toBe(1);
    expect((await (await unread(request("unread", 2))).json()).data).toEqual({ unreadCount: 0, conversations: [] });
  });

  it("pages older and new messages without gaps when timestamps tie and rejects foreign cursors", async () => {
    const conversation = await direct();
    const messageIds = Array.from({ length: 7 }, (_, i) => conversation.id + "-" + i);
    await prisma.chatMessage.createMany({ data: messageIds.map(id => ({ id, conversationId: conversation.id,
      senderId: ids[1], content: id, createdAt: new Date("2026-10-22T01:00:00Z") })) });
    const latest = await (await messages(request("messages?limit=2"), context(conversation.id))).json();
    expect(latest.data.items.map((row: { id: string }) => row.id)).toEqual(messageIds.slice(5));
    const older = await (await messages(request("messages?limit=2&cursor=" + latest.data.nextCursor), context(conversation.id))).json();
    expect(older.data.items.map((row: { id: string }) => row.id)).toEqual(messageIds.slice(3, 5));
    const fresh: string[] = [];
    let after: string | null = messageIds[0];
    do {
      const result = await (await messages(request("messages?limit=2&after=" + after), context(conversation.id))).json();
      fresh.push(...result.data.items.map((row: { id: string }) => row.id));
      after = result.data.nextCursor;
    } while (after);
    expect(fresh).toEqual(messageIds.slice(1));
    const foreign = await direct(0, 2);
    expect((await messages(request("messages?cursor=" + messageIds[0]), context(foreign.id))).status).toBe(422);
    expect((await messages(request("messages?cursor=" + messageIds[0] + "&after=" + messageIds[0]), context(conversation.id))).status).toBe(422);
  });

  it("paginates only owned conversations with a stable final tie breaker", async () => {
    await direct(); await direct(0, 2);
    const first = await (await conversations(request("conversations?limit=1"))).json();
    const second = await (await conversations(request("conversations?limit=1&page=" + first.data.nextPage))).json();
    expect(first.data.items).toHaveLength(1); expect(second.data.items).toHaveLength(1);
    expect(first.data.items[0].id).not.toBe(second.data.items[0].id);
    expect(second.data.nextPage).toBeNull();
    expect((await detail(request("detail"), context(first.data.items[0].id))).status).toBe(200);
  });

  it("sends files with or without text, stores bytes/audit and authorizes downloads", async () => {
    const conversation = await direct();
    const text = "Tài liệu kiểm thử tiếng Việt";
    const response = await send(uploadRequest([{ name: "bao cao thử nghiệm.txt", type: "text/plain", content: text }]), context(conversation.id));
    expect(response.status).toBe(201);
    const { data } = await response.json();
    expect(data.content).toBe(""); expect(data.attachments).toHaveLength(1);
    expect(data.attachments[0]).not.toHaveProperty("storageKey");
    const id = data.attachments[0].id;
    const record = await prisma.chatAttachment.findUniqueOrThrow({ where: { id } });
    expect(await fileExists(record.storageKey)).toBe(true);
    const downloaded = await attachment(request("attachment", 1), context(id));
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers.get("cache-control")).toBe("private, no-store");
    const payload = await downloaded.json();
    expect(Buffer.from(payload.data.base64, "base64").toString()).toBe(text);
    expect(payload.data.name).toBe("bao cao thử nghiệm.txt");
    expect((await attachment(request("attachment", 2), context(id))).status).toBe(404);
    expect((await attachment(new Request("http://localhost/api/mobile/chat/attachments/" + id), context(id))).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { entityId: conversation.id, action: "chat.attachment.upload" } })).toBe(1);
    const withText = await send(uploadRequest([{ name: "note.txt", type: "text/plain", content: "data" }], 0, "Nội dung đính kèm"), context(conversation.id));
    expect(withText.status).toBe(201);
    expect((await withText.json()).data.content).toBe("Nội dung đính kèm");
    const details = await (await detail(request("detail"), context(conversation.id))).json();
    expect(details.data.uploadLimits).toMatchObject({ maxFileSizeBytes: MAX_FILE_SIZE_BYTES, maxFiles: MAX_FILES_PER_BATCH });
  });

  it("protects the attachment browser with Bearer membership and validates its filters", async () => {
    const conversation = await direct();
    expect((await attachments(new Request("http://localhost/api/mobile/chat/files"), context(conversation.id))).status).toBe(401);
    expect((await attachments(request("files", 3), context(conversation.id))).status).toBe(401);
    const outsider = await attachments(request("files", 2), context(conversation.id));
    expect(outsider.status).toBe(404);
    expect(await outsider.json()).not.toHaveProperty("data");
    expect((await attachments(request("files"), context("missing-conversation"))).status).toBe(404);
    for (const query of ["limit=51", "limit=0", "limit=1.5", "cursor=" + "x".repeat(192), "senderId=" + "x".repeat(192)]) {
      expect((await attachments(request("files?" + query), context(conversation.id))).status).toBe(422);
    }
    const empty = await attachments(request("files"), context(conversation.id));
    expect(empty.headers.get("cache-control")).toBe("private, no-store");
    expect((await empty.json()).data).toEqual({ items: [], senders: [], totalItems: 0, nextCursor: null });
    expect((await attachmentOptions()).headers.get("access-control-allow-headers")).toContain("Authorization");
  });

  it("lists old attachments across all messages, pages ties without gaps and filters by sender", async () => {
    const conversation = await direct();
    const file = (name: string) => ({ name, type: "text/plain", content: "fixture attachment" });
    const first = await (await send(uploadRequest([file("first.txt"), file("second.txt")]), context(conversation.id))).json();
    const second = await (await send(uploadRequest([file("reply.txt")], 1), context(conversation.id))).json();
    const attachmentIds: string[] = [...first.data.attachments, ...second.data.attachments].map(file => file.id);
    await prisma.chatAttachment.updateMany({ where: { id: { in: attachmentIds } }, data: { createdAt: new Date("2026-10-22T06:00:00Z") } });
    await prisma.chatMessage.updateMany({ where: { id: { in: [first.data.id, second.data.id] } }, data: { createdAt: new Date("2026-10-22T06:00:00Z") } });
    await prisma.chatMessage.createMany({ data: Array.from({ length: 25 }, (_, index) => ({ conversationId: conversation.id,
      senderId: ids[0], content: "Newer text " + index, createdAt: new Date("2026-10-23T06:00:00Z") })) });
    const latest = await (await messages(request("messages"), context(conversation.id))).json();
    expect(latest.data.items).toHaveLength(20);
    expect(latest.data.items.every((message: { attachments: unknown[] }) => message.attachments.length === 0)).toBe(true);

    const page = await (await attachments(request("files?limit=2"), context(conversation.id))).json();
    const older = await (await attachments(request("files?limit=2&cursor=" + page.data.nextCursor), context(conversation.id))).json();
    expect(page.data.totalItems).toBe(3);
    expect(page.data.items).toHaveLength(2);
    expect(older.data.items).toHaveLength(1);
    expect(older.data.nextCursor).toBeNull();
    expect([...page.data.items, ...older.data.items].map((file: { id: string }) => file.id)).toEqual([...attachmentIds].sort().reverse());
    expect(page.data.senders.map((sender: { id: string }) => sender.id).sort()).toEqual([ids[0], ids[1]].sort());
    expect(page.data.items[0]).toMatchObject({ contentType: "text/plain", size: 18, createdAt: "2026-10-22T06:00:00.000Z", sender: { id: expect.any(String) } });
    expect(JSON.stringify(page.data)).not.toMatch(/storageKey|downloadUrl|passwordHash|\/api\/chat\//);
    expect(page.data.items[0]).not.toHaveProperty("url");

    const filtered = await (await attachments(request("files?senderId=" + ids[1]), context(conversation.id))).json();
    expect(filtered.data.totalItems).toBe(1);
    expect(filtered.data.items[0].originalName).toBe("reply.txt");
    expect(filtered.data.senders).toHaveLength(2);
    const none = await (await attachments(request("files?senderId=" + ids[2]), context(conversation.id))).json();
    expect(none.data.items).toEqual([]);
    expect(none.data.totalItems).toBe(0);
    const foreign = await direct(0, 2);
    expect((await attachments(request("files?cursor=" + attachmentIds[0]), context(foreign.id))).status).toBe(422);
    expect((await attachments(request("files?cursor=" + first.data.attachments[0].id + "&senderId=" + ids[1]), context(conversation.id))).status).toBe(422);
    expect((await attachment(request("file", 1), context(attachmentIds[0]))).status).toBe(200);
  });

  it("rejects invalid, oversized/excess files and outsiders before storing anything", async () => {
    const conversation = await direct();
    const basic = { name: "document.txt", type: "text/plain", content: "data" };
    expect((await send(uploadRequest([basic], 2), context(conversation.id))).status).toBe(404);
    expect((await send(uploadRequest([{ ...basic, name: "bad.exe", type: "application/octet-stream" }]), context(conversation.id))).status).toBe(422);
    expect((await send(uploadRequest([{ ...basic, content: "" }]), context(conversation.id))).status).toBe(422);
    expect((await send(uploadRequest(Array.from({ length: MAX_FILES_PER_BATCH + 1 }, () => basic)), context(conversation.id))).status).toBe(422);
    expect((await send(uploadRequest([{ ...basic, content: "x".repeat(MAX_FILE_SIZE_BYTES + 1) }]), context(conversation.id))).status).toBe(422);
    expect(await prisma.chatMessage.count({ where: { conversationId: conversation.id } })).toBe(0);
  });

  it("requires Google connection and checks membership before creating Meet", async () => {
    const conversation = await direct();
    expect((await meet(request("meet", 2, {}), context(conversation.id))).status).toBe(404);
    const response = await meet(request("meet", 0, {}), context(conversation.id));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("GOOGLE_OAUTH_NOT_CONNECTED");
    expect(await prisma.chatMessage.count({ where: { conversationId: conversation.id } })).toBe(0);
  });

  it("persists a Meet invitation/audit using real DB while Google HTTP is stubbed", async () => {
    const conversation = await direct();
    vi.stubEnv("GOOGLE_OAUTH_ENCRYPTION_KEY", Buffer.alloc(32, 8).toString("base64"));
    await prisma.googleOAuthConnection.create({ data: { userId: ids[0], accessTokenEncrypted: encryptGoogleSecret("test-token-not-real"),
      accessTokenExpiresAt: new Date(Date.now() + 3600000), scope: "https://www.googleapis.com/auth/meetings.space.created" } });
    const google = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      name: "spaces/test-fixture", meetingUri: "https://meet.google.com/abc-defg-hij", meetingCode: "abc-defg-hij",
    }), { status: 200 }));
    try {
      const response = await meet(request("meet", 0, {}), context(conversation.id));
      expect(response.status).toBe(201);
      const { data } = await response.json();
      expect(data).toMatchObject({ type: "MEET_INVITE", senderId: ids[0], content: "https://meet.google.com/abc-defg-hij" });
      expect(google).toHaveBeenCalledWith("https://meet.googleapis.com/v2/spaces", expect.objectContaining({ method: "POST" }));
      expect(await prisma.auditLog.count({ where: { entityId: conversation.id, action: "chat.meet.create" } })).toBe(1);
      const other = await (await messages(request("messages", 1), context(conversation.id))).json();
      expect(other.data.items[0]).toMatchObject({ id: data.id, isMine: false });
    } finally { google.mockRestore(); }
  });

  it("returns a reconnect action for stored partial consent and does not create an invitation", async () => {
    const conversation = await direct();
    await prisma.googleOAuthConnection.create({ data: { userId: ids[0], accessTokenEncrypted: "unused-test-token",
      scope: "openid email profile", accessTokenExpiresAt: new Date(Date.now() + 3600000) } });
    const response = await meet(request("meet", 0, {}), context(conversation.id));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("GOOGLE_OAUTH_RECONNECT_REQUIRED");
    expect(await prisma.chatMessage.count({ where: { conversationId: conversation.id } })).toBe(0);
  });

  it("starts mobile OAuth with Bearer/PKCE and a public callback, without Web cookies", async () => {
    const conversation = await direct();
    const returnUri = `exp://192.168.1.10:8081/--/google-auth?conversationId=${conversation.id}`;
    const result = await connectGoogle(request("google/connect", 0, { returnUri }));
    expect(result.status).toBe(200);
    const authorization = new URL((await result.json()).data.authorizationUrl);
    expect(authorization.hostname).toBe("accounts.google.com");
    expect(authorization.searchParams.get("redirect_uri")).toBe("https://oauth.example.invalid/api/mobile/integrations/google/callback");
    const attempt = await prisma.mobileGoogleOAuthAttempt.findFirstOrThrow({ where: { session: { userId: ids[0] } } });
    expect(attempt.id).not.toBe(authorization.searchParams.get("state"));
    expect(createPkceChallenge(decryptGoogleSecret(attempt.verifierEncrypted))).toBe(authorization.searchParams.get("code_challenge"));
    expect(attempt.returnUri).toBe(returnUri);
    expect((await connectGoogle(new Request("http://localhost/api/mobile/integrations/google/connect", { method: "POST" }))).status).toBe(401);
    for (const uri of ["https://evil.example/google-auth?conversationId=x", "kltnmobile://other?conversationId=x", "exp://host/--/google-auth?conversationId=x&next=evil"]) {
      expect((await connectGoogle(request("google/connect", 0, { returnUri: uri }))).status).toBe(422);
    }
    expect((await connectGoogle(request("google/connect", 0, { returnUri, userId: ids[1] }))).status).toBe(422);
  });

  it("saves mobile consent to the right employee and redirects back to Expo Go once", async () => {
    const conversation = await direct();
    const start = await (await connectGoogle(request("google/connect", 0, {
      returnUri: `exp://192.168.1.10:8081/--/google-auth?conversationId=${conversation.id}`,
    }))).json();
    const authorization = new URL(start.data.authorizationUrl);
    const callbackUrl = new URL(authorization.searchParams.get("redirect_uri")!);
    callbackUrl.searchParams.set("state", authorization.searchParams.get("state")!); callbackUrl.searchParams.set("code", "fixture-code");
    const google = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "fixture-access", refresh_token: "fixture-refresh",
        expires_in: 3600, scope: "openid https://www.googleapis.com/auth/meetings.space.created" })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ email: "fixture@example.invalid" })));
    try {
      const response = await googleCallback(new Request(callbackUrl));
      expect(response.status).toBe(307);
      const returned = new URL(response.headers.get("location")!);
      expect(returned.protocol).toBe("exp:"); expect(returned.searchParams.get("google")).toBe("connected");
      expect(returned.searchParams.get("conversationId")).toBe(conversation.id);
      const tokenBody = google.mock.calls[0][1]?.body as URLSearchParams;
      expect(tokenBody.get("redirect_uri")).toBe("https://oauth.example.invalid/api/mobile/integrations/google/callback");
      expect(createPkceChallenge(tokenBody.get("code_verifier")!)).toBe(authorization.searchParams.get("code_challenge"));
      expect((await (await googleStatus(request("google/status"))).json()).data).toMatchObject({ connected: true, googleEmail: "fixture@example.invalid" });
      expect((await (await googleStatus(request("google/status", 1))).json()).data.connected).toBe(false);
      expect((await googleCallback(new Request(callbackUrl))).status).toBe(400);
      expect(google).toHaveBeenCalledTimes(2);
      expect(await prisma.mobileGoogleOAuthAttempt.count({ where: { session: { userId: ids[0] } } })).toBe(0);
    } finally { google.mockRestore(); }
  });

  it.each(["cancelled", "missing_permissions", "expired", "invalid_session"])("returns mobile OAuth result %s without granting an invalid connection", async expected => {
    const conversation = await direct();
    const start = await (await connectGoogle(request("google/connect", 0, { returnUri: `kltnmobile://google-auth?conversationId=${conversation.id}` }))).json();
    const authorization = new URL(start.data.authorizationUrl);
    const callback = new URL(authorization.searchParams.get("redirect_uri")!);
    callback.searchParams.set("state", authorization.searchParams.get("state")!);
    if (expected === "cancelled") callback.searchParams.set("error", "access_denied"); else callback.searchParams.set("code", "fixture-code");
    if (expected === "expired") await prisma.mobileGoogleOAuthAttempt.updateMany({ where: { session: { userId: ids[0] } }, data: { expiresAt: new Date(0) } });
    if (expected === "invalid_session") await revokeMobileSession(tokens[0].refreshToken);
    const google = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ access_token: "fixture-token", scope: "openid email" })));
    try {
      const response = await googleCallback(new Request(callback));
      expect(new URL(response.headers.get("location")!).searchParams.get("google")).toBe(expected);
      expect(await prisma.googleOAuthConnection.count({ where: { userId: ids[0] } })).toBe(0);
      expect(google).toHaveBeenCalledTimes(expected === "missing_permissions" ? 1 : 0);
    } finally { google.mockRestore(); }
  });

  it("refuses localhost OAuth callbacks on phones instead of redirecting to an unreachable URL", async () => {
    vi.stubEnv("GOOGLE_MOBILE_PUBLIC_ORIGIN", "http://localhost:3000");
    try {
      const response = await connectGoogle(request("google/connect", 0, { returnUri: "kltnmobile://google-auth?conversationId=fixture" }));
      expect(response.status).toBe(503);
      expect((await response.json()).error.code).toBe("GOOGLE_MOBILE_CALLBACK_NOT_CONFIGURED");
    } finally { vi.stubEnv("GOOGLE_MOBILE_PUBLIC_ORIGIN", "https://oauth.example.invalid"); }
  });

  it("does not link Google when the mobile session ends during the provider exchange", async () => {
    const start = await (await connectGoogle(request("google/connect", 0, { returnUri: "kltnmobile://google-auth?conversationId=fixture" }))).json();
    const authorization = new URL(start.data.authorizationUrl);
    const callback = new URL(authorization.searchParams.get("redirect_uri")!);
    callback.searchParams.set("state", authorization.searchParams.get("state")!); callback.searchParams.set("code", "fixture-code");
    const google = vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => {
      await revokeMobileSession(tokens[0].refreshToken);
      return new Response(JSON.stringify({ access_token: "fixture-access", refresh_token: "fixture-refresh",
        scope: "https://www.googleapis.com/auth/meetings.space.created" }));
    }).mockResolvedValueOnce(new Response(JSON.stringify({ email: "fixture@example.invalid" })));
    try {
      const response = await googleCallback(new Request(callback));
      expect(new URL(response.headers.get("location")!).searchParams.get("google")).toBe("invalid_session");
      expect(await prisma.googleOAuthConnection.count({ where: { userId: ids[0] } })).toBe(0);
    } finally { google.mockRestore(); }
  });
});
