import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, ForbiddenError } from "@/lib/errors";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), roles: vi.fn(), feed: vi.fn(), read: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(),
}));

vi.mock("@/lib/mobile-auth", () => ({
  getMobileAuthUser: mocks.auth,
  mobileOptions: () => new Response(null, { status: 204 }),
  mobileSuccess: (data: unknown, message: string, status = 200) => Response.json({ success: true, data, message }, { status }),
  mobileError: (code: string, message: string, status: number) => Response.json({ success: false, error: { code, message } }, { status }),
}));
vi.mock("@/lib/rbac", () => ({ getUserRoles: mocks.roles }));
vi.mock("../service", () => ({ getCalendarFeed: mocks.feed, getCalendarEventDetail: mocks.read }));
vi.mock("../event-service", () => ({ createCalendarEvent: mocks.create, updateCalendarEvent: mocks.update, deleteCalendarEvent: mocks.remove }));

import { GET as feed } from "@/app/api/mobile/calendar/feed/route";
import { POST } from "@/app/api/mobile/calendar/events/route";
import { PATCH, DELETE } from "@/app/api/mobile/calendar/events/[id]/route";

const base = "http://localhost/api/mobile/calendar";
const id = "cmwg5g1f400399waslnlyia0e";
const actor = { userId: "me", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
const input = { title: "Họp", startDate: "2026-11-20" };
const revision = "2026-11-01T00:00:00.000Z";
const context = { params: Promise.resolve({ id }) };
const json = (method: "PATCH" | "POST", body: object) => new Request(`${base}/events`, { method, body: JSON.stringify(body) });

describe("mobile calendar gateway", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ id: actor.userId, role: actor.role });
    mocks.roles.mockResolvedValue(actor.roles);
  });

  it("requires an active session and parses false as false", async () => {
    const request = new Request(`${base}/feed?from=2026-11-01&to=2026-11-30&personalOnly=false`);
    mocks.auth.mockResolvedValueOnce(null);
    expect((await feed(request)).status).toBe(401);
    expect(mocks.feed).not.toHaveBeenCalled();
    expect((await feed(request)).headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.feed).toHaveBeenCalledWith(actor, { from: "2026-11-01", to: "2026-11-30", personalOnly: false });
  });

  it("validates dates and passes the actor to the shared creation service", async () => {
    expect((await POST(json("POST", { ...input, endDate: "2026-11-19" }))).status).toBe(422);
    expect(mocks.create).not.toHaveBeenCalled();
    mocks.create.mockRejectedValue(new ForbiddenError());
    expect((await POST(json("POST", { ...input, scope: "COMPANY" }))).status).toBe(403);
    expect(mocks.create).toHaveBeenCalledWith(actor, expect.objectContaining({ scope: "COMPANY" }));
  });

  it("passes the revision to writes and reports concurrent changes", async () => {
    mocks.update.mockRejectedValue(new ConflictError());
    expect((await PATCH(json("PATCH", { ...input, revision }), context)).status).toBe(409);
    expect(mocks.update).toHaveBeenCalledWith(actor, id, expect.objectContaining(input), new Date(revision));
    mocks.remove.mockResolvedValue({ id });
    const request = new Request(`${base}/events/${id}?revision=${revision}`, { method: "DELETE" });
    expect((await DELETE(request, context)).status).toBe(200);
    expect(mocks.remove).toHaveBeenCalledWith(actor, id, new Date(revision));
  });
});
