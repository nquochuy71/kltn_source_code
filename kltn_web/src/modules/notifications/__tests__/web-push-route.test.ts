import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/notifications/web-push/[operation]/route";

const db = vi.hoisted(() => ({
  findUser: vi.fn(),
  transaction: vi.fn(),
  executeRaw: vi.fn(),
  findSubscription: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/lib/actor", () => ({ getActor: vi.fn().mockResolvedValue({ userId: "current-user" }) }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findFirst: db.findUser }, $transaction: db.transaction } }));

const keys = { p256dh: "a".repeat(87), auth: "b".repeat(22) };
const endpoint = "https://fcm.googleapis.com/fcm/send/demo";
const publicOrigin = "https://erp.example.test";
const internalOrigin = "https://0.0.0.0:3000";

function subscribe(origin: string | undefined, serverOrigin = internalOrigin) {
  return POST(new Request(`${serverOrigin}/api/notifications/web-push/subscribe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-Host": "other.example.test",
      ...(origin ? { Origin: origin } : {}),
    },
    body: JSON.stringify({ endpoint, keys }),
  }), { params: Promise.resolve({ operation: "subscribe" }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("APP_URL", `${publicOrigin}/`);
  vi.stubEnv("NEXTAUTH_URL", "");
  vi.stubEnv("WEB_PUSH_ENABLED", "true");
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
  vi.stubEnv("VAPID_SUBJECT", "mailto:test@example.test");
  db.findUser.mockResolvedValue({ id: "current-user" });
  db.transaction.mockImplementation(callback => callback({
    $executeRaw: db.executeRaw,
    webPushSubscription: { findUnique: db.findSubscription, upsert: db.upsert },
  }));
});

afterEach(() => vi.unstubAllEnvs());

it("stores a subscription for the configured public origin behind the reverse proxy", async () => {
  const response = await subscribe(publicOrigin);
  expect(response.status).toBe(200);
  expect(db.upsert).toHaveBeenCalledWith({
    where: { endpoint },
    create: { userId: "current-user", endpoint, ...keys },
    update: { ...keys, revokedAt: null },
  });
});

it.each([undefined, "https://other.example.test", internalOrigin])("rejects a missing or untrusted origin (%s)", async origin => {
  expect((await subscribe(origin)).status).toBe(403);
  expect(db.transaction).not.toHaveBeenCalled();
});

it("allows a direct local request without a configured public URL", async () => {
  vi.stubEnv("APP_URL", "");
  expect((await subscribe("http://localhost:3000", "http://localhost:3000")).status).toBe(200);
});
