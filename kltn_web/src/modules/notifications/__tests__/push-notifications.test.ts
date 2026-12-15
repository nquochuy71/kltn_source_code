import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), existing: vi.fn(), create: vi.fn(), remove: vi.fn(), update: vi.fn(), audit: vi.fn(), lock: vi.fn(),
  notificationList: vi.fn(), notificationFind: vi.fn(), notificationUpdate: vi.fn(), devices: vi.fn(),
  enqueue: vi.fn(), jobs: vi.fn(), job: vi.fn(), claim: vi.fn(), fetch: vi.fn(), auth: vi.fn(), transaction: vi.fn(),
  chatMessage: vi.fn(), chatRead: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: {
  notificationPreference: { findUnique: async () => null },
  $transaction: mocks.transaction,
  mobileSession: { findFirst: mocks.session },
  mobilePushDevice: { findFirst: mocks.existing, findMany: mocks.devices, create: mocks.create, deleteMany: mocks.remove, update: mocks.update, updateMany: mocks.update },
  notification: { findMany: mocks.notificationList, findFirst: mocks.notificationFind, update: mocks.notificationUpdate },
  mobilePushDelivery: { findMany: mocks.jobs, findUnique: mocks.job, updateMany: mocks.claim, createMany: mocks.enqueue },
  auditLog: { create: mocks.audit }, $queryRaw: mocks.lock, $executeRaw: mocks.lock,
  chatMessage: { findFirst: mocks.chatMessage }, chatParticipant: { findUnique: mocks.chatRead },
} }));
vi.mock("@/lib/mobile-auth", () => ({
  getMobileAuthSession: mocks.auth, mobileOptions: () => new Response(null, { status: 204 }),
  mobileSuccess: (data: unknown) => Response.json({ success: true, data }),
  mobileError: (code: string, message: string, status: number) => Response.json({ success: false, error: { code, message } }, { status }),
}));
import { prisma } from "@/lib/db";
import { registerPushDevice, unregisterPushDevice } from "../push-devices";
import { dispatchMobilePushes } from "../push-delivery";
import { notificationPreview, pushNotificationContent, taskAssignmentAggregateContent } from "../push-content";
import { POST, DELETE } from "@/app/api/mobile/notifications/devices/route";

const projectId = "b0d0b5be-a111-4111-8111-c0fa11111111";
const input = { installationId: "b0d0b5be-a222-4222-8222-c0fa22222222", token: "ExpoPushToken[fixture-token]", projectId, platform: "android" };
const delivery = () => ({
  id: "job", deviceId: "device", notificationId: "notification", status: "PENDING", attempts: 1,
  leaseUntil: new Date(Date.now() + 90_000), ticketId: null as string | null, createdAt: new Date(),
  notification: { id: "notification", userId: "recipient", read: false, title: "A new notification", body: "private detail", link: "/private" },
  device: { id: "device", userId: "recipient", token: input.token, projectId, disabledAt: null as Date | null,
    session: { userId: "recipient", revokedAt: null as Date | null, expiresAt: new Date(Date.now() + 3_600_000) },
    user: { active: true, deletedAt: null } },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MOBILE_PUSH_ENABLED", "true"); vi.stubEnv("EXPO_PUSH_PROJECT_ID", projectId);
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.transaction.mockImplementation(async callback => callback(prisma));
  mocks.session.mockResolvedValue({ id: "session" }); mocks.existing.mockResolvedValue(null);
  mocks.auth.mockResolvedValue({ user: { id: "recipient" }, sessionId: "session" });
  mocks.notificationList.mockResolvedValue([]); mocks.jobs.mockResolvedValue([]);
  mocks.claim.mockResolvedValue({ count: 1 }); mocks.devices.mockResolvedValue([{ id: "device" }]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("device/session binding", () => {
  it("rejects a revoked session before changing any installation", async () => {
    mocks.session.mockResolvedValue(null);
    await expect(registerPushDevice("recipient", "revoked", input)).rejects.toMatchObject({ httpStatus: 401 });
    expect(mocks.remove).not.toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled();
  });
  it("replaces an old account binding and its queued deliveries using cascading device deletion", async () => {
    await registerPushDevice("recipient", "session", input);
    expect(mocks.remove).toHaveBeenCalledWith({ where: { OR: [{ installationId: input.installationId }, { token: input.token }] } });
    expect(mocks.create).toHaveBeenCalledWith({ data: { ...input, userId: "recipient", sessionId: "session" } });
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(input.token);
  });
  it("preserves queued deliveries when the same binding registers again", async () => {
    mocks.existing.mockResolvedValue({ id: "same" });
    await registerPushDevice("recipient", "session", input);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "same" }, data: { disabledAt: null } });
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("rejects mismatched projects and client-supplied ownership fields", async () => {
    await expect(registerPushDevice("recipient", "session", { ...input, projectId: input.installationId })).rejects.toMatchObject({ httpStatus: 422 });
    await expect(registerPushDevice("recipient", "session", { ...input, userId: "other" })).rejects.toThrow();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("unregisters only the authenticated binding", async () => {
    await unregisterPushDevice("recipient", "session", { installationId: input.installationId });
    expect(mocks.remove).toHaveBeenCalledWith({ where: { installationId: input.installationId, userId: "recipient", sessionId: "session" } });
  });
  it("authenticates registration/removal and rejects malformed JSON", async () => {
    const request = (body: string) => new Request("http://localhost/api/mobile/notifications/devices", { method: "POST", body });
    mocks.auth.mockResolvedValueOnce(null);
    expect((await POST(request(JSON.stringify(input)))).status).toBe(401);
    expect((await POST(request("{"))).status).toBe(422);
    expect((await POST(request(JSON.stringify(input)))).headers.get("Cache-Control")).toBe("private, no-store");
    expect((await DELETE(request(JSON.stringify({ installationId: input.installationId })))).status).toBe(200);
  });
});

describe("durable Expo push delivery", () => {
  function queue(row = delivery()) {
    mocks.jobs.mockResolvedValue([{ id: row.id, status: row.status }]); mocks.job.mockResolvedValue(row); return row;
  }
  it("does no work until configured", async () => {
    vi.stubEnv("MOBILE_PUSH_ENABLED", "false");
    expect(await dispatchMobilePushes()).toMatchObject({ enabled: false, processed: 0 });
    expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.jobs).not.toHaveBeenCalled();
  });
  it("materializes the outbox atomically and keeps failed enqueue attempts retryable", async () => {
    mocks.notificationList.mockResolvedValue([{ id: "new" }]);
    mocks.notificationFind.mockResolvedValue({ id: "new", userId: "recipient", read: false, createdAt: new Date() });
    mocks.enqueue.mockRejectedValueOnce(new Error("device deleted concurrently"));
    expect(await dispatchMobilePushes()).toMatchObject({ enqueueFailures: 1 });
    expect(mocks.notificationUpdate).not.toHaveBeenCalled();
    await dispatchMobilePushes();
    expect(mocks.enqueue).toHaveBeenLastCalledWith({ data: [{ notificationId: "new", deviceId: "device" }], skipDuplicates: true });
    expect(mocks.notificationUpdate).toHaveBeenCalledWith({ where: { id: "new" }, data: { pushPending: false } });
  });
  it.each(["revoked", "expired-session", "inactive-user", "read", "wrong-owner", "wrong-project", "disabled"])("cancels %s without calling Expo", async reason => {
    const row = delivery();
    if (reason === "revoked") row.device.session.revokedAt = new Date();
    if (reason === "expired-session") row.device.session.expiresAt = new Date(0);
    if (reason === "inactive-user") row.device.user.active = false;
    if (reason === "read") row.notification.read = true;
    if (reason === "wrong-owner") row.device.userId = "other";
    if (reason === "wrong-project") row.device.projectId = "other";
    if (reason === "disabled") row.device.disabledAt = new Date();
    queue(row); await dispatchMobilePushes();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "CANCELLED" }) }));
  });
  it.each([true, false])("checks a chat read cursor before enqueueing, alreadyRead=%s", async alreadyRead => {
    const time = new Date("2026-10-28T00:00:00Z");
    mocks.notificationList.mockResolvedValue([{ id: "chat" }]);
    mocks.notificationFind.mockResolvedValue({ id: "chat", userId: "recipient", type: "CHAT_MESSAGE", entityId: "message-b", createdAt: new Date(), read: false });
    mocks.chatMessage.mockResolvedValue({ id: "message-b", conversationId: "conversation", createdAt: time });
    mocks.chatRead.mockResolvedValue({ lastReadAt: time, lastReadMessageId: alreadyRead ? "message-b" : "message-a" });
    await dispatchMobilePushes();
    if (alreadyRead) {
      expect(mocks.enqueue).not.toHaveBeenCalled();
      expect(mocks.notificationUpdate).toHaveBeenCalledWith({ where: { id: "chat" }, data: { pushPending: false, read: true, readAt: expect.any(Date) } });
    } else expect(mocks.enqueue).toHaveBeenCalled();
  });
  it("skips a delivery claimed by a concurrent worker", async () => {
    queue(); mocks.claim.mockResolvedValue({ count: 0 });
    await dispatchMobilePushes(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("does not send a chat preview if the recipient has already read its message", async () => {
    const row = { ...delivery(), notification: { ...delivery().notification, type: "CHAT_MESSAGE", entityId: "message-read" } };
    queue(row);
    const time = new Date("2026-11-08T00:00:00Z");
    mocks.chatMessage.mockResolvedValue({ id: "message-read", conversationId: "conversation", createdAt: time });
    mocks.chatRead.mockResolvedValue({ lastReadAt: time, lastReadMessageId: "message-read" });
    await dispatchMobilePushes();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "CANCELLED", lastErrorCode: "INACTIVE_OR_READ" }) }));
  });
  it("rechecks a binding removed after claim before sending the batch", async () => {
    const row = queue(); mocks.job.mockResolvedValueOnce(row).mockResolvedValueOnce(null);
    await dispatchMobilePushes(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("sends event content and preserves the authenticated notification destination", async () => {
    queue(); mocks.fetch.mockResolvedValue(Response.json({ data: [{ status: "ok", id: "ticket" }] }));
    await dispatchMobilePushes();
    const message = JSON.parse(mocks.fetch.mock.calls[0][1].body)[0];
    expect(message.data).toEqual({ notificationId: "notification", recipientId: "recipient" });
    expect(message).toMatchObject({ title: "A new notification", body: "private detail" });
    expect(message).not.toHaveProperty("link");
    expect(message.data).not.toHaveProperty("link");
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "RECEIPT", ticketId: "ticket" }) }));
  });
  it.each([
    ["CHAT_MESSAGE", "Trang gửi tin nhắn", "Anh kiểm tra hồ sơ giúp em nhé."],
    ["CHAT_MESSAGE", "Trang mời bạn họp", "Lời mời Google Meet. Nhấn để tham gia."],
    ["TASK_REMINDER", "Nhắc hạn công việc", "Đối soát bảng công tháng 11 · Hạn 10/11"],
    ["LEAVE_REQUEST", "Khoa gửi đơn nghỉ phép cần duyệt", "Nghỉ phép năm · 0,5 ngày · Buổi sáng · 09/11/2026"],
    ["CALENDAR_REMINDER", "Nhắc lịch sắp tới", "Họp rà soát hồ sơ — 09/11/2026"],
    ["INVOICE_OVERDUE_DIGEST", "Có 24 hóa đơn quá hạn", "Tổng dư nợ: 152.900.000 ₫"],
  ])("delivers the actual %s event content", async (type, title, body) => {
    const row = { ...delivery(), notification: { ...delivery().notification, type, title, body } };
    queue(row);
    mocks.fetch.mockResolvedValue(Response.json({ data: [{ status: "ok", id: "ticket" }] }));
    await dispatchMobilePushes();
    expect(JSON.parse(mocks.fetch.mock.calls[0][1].body)[0]).toMatchObject({ title, body });
  });
  it("backs off after a 429 and stops after five attempts", async () => {
    const row = queue(); mocks.fetch.mockImplementation(async () => new Response(null, { status: 429 }));
    await dispatchMobilePushes();
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PENDING", lastErrorCode: "HTTP_429" }) }));
    row.attempts = 5; await dispatchMobilePushes();
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });
  it.each(["PENDING", "RECEIPT"])("disables an unregistered device from a %s response", async status => {
    const row = delivery(); row.status = status; row.ticketId = status === "RECEIPT" ? "ticket" : null; queue(row);
    const error = { status: "error", details: { error: "DeviceNotRegistered" } };
    mocks.fetch.mockResolvedValue(Response.json({ data: status === "PENDING" ? [error] : { ticket: error } }));
    await dispatchMobilePushes();
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "device", token: input.token }, data: { disabledAt: expect.any(Date) } });
  });
  it("does not resend accepted notifications when receipt lookup is unavailable", async () => {
    const row = delivery(); row.status = "RECEIPT"; row.ticketId = "ticket"; queue(row);
    mocks.fetch.mockRejectedValue(new Error("offline")); await dispatchMobilePushes();
    expect(mocks.fetch.mock.calls[0][0]).toContain("getReceipts");
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ lastErrorCode: "RECEIPT_UNAVAILABLE" }) }));
    expect(mocks.claim.mock.calls.at(-1)![0].data.status).toBeUndefined();
  });
  it("expires old queued notifications instead of showing obsolete alerts", async () => {
    const row = delivery(); row.createdAt = new Date(0); queue(row); await dispatchMobilePushes();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED", lastErrorCode: "EXPIRED" }) }));
  });
});

describe("push content formatting", () => {
  it("normalizes whitespace and controls without removing Vietnamese or punctuation", () => {
    expect(notificationPreview("  Chào\nTrang\t— hồ sơ\u0000 mới!  ")).toBe("Chào Trang — hồ sơ mới!");
  });
  it("caps Unicode previews without cutting emoji and keeps the payload below 4 KB", () => {
    const content = pushNotificationContent({ title: "📅".repeat(200), body: "😀".repeat(1000) });
    expect(Array.from(content.title)).toHaveLength(120);
    expect(Array.from(content.body!)).toHaveLength(320);
    expect(content.body).toBe(`${"😀".repeat(319)}…`);
    expect(Buffer.byteLength(JSON.stringify({ ...content, data: { notificationId: "n", recipientId: "u" } }), "utf8")).toBeLessThan(4096);
  });
  it("does not insert a generic instruction when an event has no body", () => {
    expect(pushNotificationContent({ title: "Khoa đã rút đơn", body: "  " })).toEqual({ title: "Khoa đã rút đơn", body: undefined });
  });
  it("preserves the assigner, task and exact destination when only one assignment is buffered", () => {
    expect(taskAssignmentAggregateContent({ title: "Trang giao: Đối soát bảng công · Hạn 10/11/2026", count: 1, link: "/work?taskId=task-1" })).toEqual({
      title: "Bạn được giao công việc mới", body: "Trang giao: Đối soát bảng công · Hạn 10/11/2026", link: "/work?taskId=task-1",
    });
  });
  it("retains one actual task preview while identifying a bulk assignment honestly", () => {
    expect(taskAssignmentAggregateContent({ title: "Trang giao: Đối soát bảng công", count: 15, link: "/work?taskId=task-1" })).toEqual({
      title: "Bạn được giao 15 công việc mới", body: "Trang giao: Đối soát bảng công · Và 14 công việc khác.", link: "/notifications/digest?kind=assigned",
    });
  });
});
