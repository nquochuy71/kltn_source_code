import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});
import { prisma } from "@/lib/db";
import { registerPushDevice } from "../push-devices";
import { NotificationService } from "../service";
import { markChatRead } from "@/modules/chat/read-state";

const users = [randomUUID(), randomUUID()];
const sessions = [randomUUID(), randomUUID()];
const projectId = randomUUID(), installationId = randomUUID(), token = `ExpoPushToken[${randomUUID()}]`;
const conversations: string[] = [];

describe.skipIf(!process.env.MOBILE_AUTH_TEST_DATABASE_URL)("push binding with PostgreSQL fixtures", () => {
  beforeAll(async () => {
    vi.stubEnv("MOBILE_PUSH_ENABLED", "true"); vi.stubEnv("EXPO_PUSH_PROJECT_ID", projectId);
    await prisma.user.createMany({ data: users.map((id, index) => ({ id, name: `Push Fixture ${index}`, email: `${id}@push-fixture.test`, passwordHash: "fixture-only", role: "ACCOUNTANT" })) });
    await prisma.mobileSession.createMany({ data: sessions.map((id, index) => ({ id, userId: users[index], refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) })) });
  });
  afterAll(async () => {
    try {
      await prisma.chatConversation.deleteMany({ where: { id: { in: conversations } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: users } } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally { vi.unstubAllEnvs(); await prisma.$disconnect(); }
  });

  it("keeps an atomic outbox flag and deduplicates a business notification", async () => {
    const input = { recipientIds: [users[0]], title: "Push fixture", dedupeKey: `fixture:${randomUUID()}` };
    await NotificationService.emit(input); await NotificationService.emit(input);
    const rows = await prisma.notification.findMany({ where: { userId: users[0] } });
    expect(rows).toHaveLength(1); expect(rows[0].pushPending).toBe(true);
  });

  it("cascades old queued deliveries when an installation moves to another account", async () => {
    const input = { installationId, token, projectId, platform: "android" };
    await registerPushDevice(users[0], sessions[0], input);
    const device = await prisma.mobilePushDevice.findUniqueOrThrow({ where: { installationId } });
    const notification = await prisma.notification.findFirstOrThrow({ where: { userId: users[0] } });
    await prisma.mobilePushDelivery.create({ data: { notificationId: notification.id, deviceId: device.id } });
    await registerPushDevice(users[1], sessions[1], input);
    expect(await prisma.mobilePushDelivery.count({ where: { deviceId: device.id } })).toBe(0);
    expect((await prisma.mobilePushDevice.findUniqueOrThrow({ where: { installationId } })).userId).toBe(users[1]);
    await prisma.mobileSession.update({ where: { id: sessions[0] }, data: { revokedAt: new Date() } });
    await expect(registerPushDevice(users[0], sessions[0], input)).rejects.toMatchObject({ httpStatus: 401 });
    expect((await prisma.mobilePushDevice.findUniqueOrThrow({ where: { installationId } })).userId).toBe(users[1]);
  });

  it("reads only chat notification messages at the persisted cursor, including tied timestamps", async () => {
    const conversation = await prisma.chatConversation.create({ data: { directKey: `push-fixture:${randomUUID()}`,
      participants: { create: users.map(userId => ({ userId })) } } });
    conversations.push(conversation.id);
    const createdAt = new Date(), prefix = randomUUID();
    const ids = [`${prefix}-a`, `${prefix}-b`];
    await prisma.chatMessage.createMany({ data: ids.map(id => ({ id, conversationId: conversation.id, senderId: users[0], content: "fixture", createdAt })) });
    await prisma.notification.createMany({ data: ids.map(id => ({ id: `notice-${id}`, userId: users[1], title: "Fixture message", type: "CHAT_MESSAGE", entityType: "ChatMessage", entityId: id })) });
    await markChatRead(users[1], conversation.id, ids[0]);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: `notice-${ids[0]}` } })).read).toBe(true);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: `notice-${ids[1]}` } })).read).toBe(false);
    await markChatRead(users[1], conversation.id, ids[1]);
    await markChatRead(users[1], conversation.id, ids[0]);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: `notice-${ids[1]}` } })).read).toBe(true);
  });
});
