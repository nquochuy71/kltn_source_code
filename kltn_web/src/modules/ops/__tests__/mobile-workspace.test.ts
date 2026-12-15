import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), permission: vi.fn(), roles: vi.fn(), myWork: vi.fn(),
  manager: vi.fn(), approve: vi.fn(), revert: vi.fn(), resolve: vi.fn(), escalate: vi.fn(),
  counts: vi.fn(), pending: vi.fn(), customers: vi.fn(), snapshot: vi.fn(), jobs: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: {
  task: { findMany: mocks.customers },
  attachment: { findMany: vi.fn().mockResolvedValue([]) },
} }));
vi.mock("@/lib/scope", () => ({ scopeUserIds: vi.fn().mockResolvedValue(["u1"]), taskScopeWhere: () => ({}) }));
vi.mock("@/lib/storage", () => ({ fileExists: vi.fn() }));
vi.mock("@/modules/tasks/deliverables-service", () => ({ TASK_DELIVERABLE_MAX_BYTES: 25 * 1024 * 1024 }));

vi.mock("@/lib/mobile-auth", () => ({
  getMobileAuthUser: mocks.auth,
  mobileOptions: () => new Response(null, { status: 204 }),
  mobileSuccess: (data: unknown) => Response.json({ success: true, data }),
  mobileError: (code: string, message: string, status: number) =>
    Response.json({ success: false, error: { code, message } }, { status }),
}));
vi.mock("@/lib/rbac", () => ({
  hasEffectivePermission: mocks.permission,
  getUserRoles: mocks.roles,
  requirePermission: vi.fn(),
}));
vi.mock("@/modules/ops/service", () => ({
  getMyWorkData: mocks.myWork,
  getKanbanWorkData: vi.fn(),
  getReviewQueueData: vi.fn(),
  getStuckTasksForUser: vi.fn(),
  getManagerDashboardData: mocks.manager,
  getMobileWorkCounts: mocks.counts,
  getMobileJobPage: mocks.jobs,
  getPendingWorkData: mocks.pending,
  getQcReviewSnapshot: mocks.snapshot,
  approveGateTask: mocks.approve,
  revertTask: mocks.revert,
  resolveStuck: mocks.resolve,
  escalateStuck: mocks.escalate,
}));

import { GET } from "@/app/api/mobile/workspace/route";
import { POST } from "@/app/api/mobile/workspace/actions/route";
import { POST as decide } from "@/app/api/mobile/tasks/[id]/qc-snapshot/route";

const request = (section: string) => new NextRequest(`http://localhost/api/mobile/workspace?section=${section}`);
const actionRequest = (body: unknown) => new NextRequest("http://localhost/api/mobile/workspace/actions", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

describe("mobile workspaces", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ id: "u1", role: "ACCOUNTANT" });
    mocks.roles.mockResolvedValue(["ACCOUNTANT"]);
    mocks.permission.mockResolvedValue(true);
  });

  it("requires authentication before loading any task data", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await GET(request("mine"))).status).toBe(401);
    expect(mocks.permission).not.toHaveBeenCalled();
    expect(mocks.myWork).not.toHaveBeenCalled();
  });

  it("hides the manager dashboard without the current DB permission", async () => {
    mocks.permission.mockImplementation(async (_id: string, permission: string) => permission !== "tasks.assign");
    expect((await GET(request("manager"))).status).toBe(403);
    expect(mocks.manager).not.toHaveBeenCalled();
  });

  it("rejects review mutations without permission and requires a reason for revert", async () => {
    mocks.permission.mockResolvedValue(false);
    expect((await POST(actionRequest({ taskId: "t1", action: "approve" }))).status).toBe(403);
    expect(mocks.approve).not.toHaveBeenCalled();
    mocks.permission.mockResolvedValue(true);
    expect((await POST(actionRequest({ taskId: "t1", action: "revert" }))).status).toBe(400);
    expect(mocks.revert).not.toHaveBeenCalled();
  });

  it("delegates approved actions to the shared task workflow with the authenticated actor", async () => {
    const response = await POST(actionRequest({ taskId: "t1", action: "resolve", note: "Đã nhận hồ sơ" }));
    expect(response.status).toBe(200);
    expect(mocks.permission).toHaveBeenCalledWith("u1", "tasks.stuck", "ACCOUNTANT");
    expect(mocks.resolve).toHaveBeenCalledWith(
      { userId: "u1", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] }, "t1", "Đã nhận hồ sơ",
    );
  });

  it("requires opening a snapshot for decisions and rejects a stale submission", async () => {
    expect((await POST(actionRequest({ taskId: "t1", action: "approve" }))).status).toBe(409);
    const context = { params: Promise.resolve({ id: "t1" }) };
    mocks.snapshot.mockResolvedValue({ submissionId: "s2", valid: true, items: [] });
    expect((await decide(actionRequest({ action: "approve", submissionId: "s1" }), context)).status).toBe(409);
    expect(mocks.approve).not.toHaveBeenCalled();
    expect((await decide(actionRequest({ action: "approve", submissionId: "s2" }), context)).status).toBe(200);
    expect(mocks.approve).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), "t1", undefined, "s2");
  });

  it("allows returning a submission with missing evidence but blocks approving it", async () => {
    const context = { params: Promise.resolve({ id: "t1" }) };
    mocks.snapshot.mockResolvedValue({ submissionId: "s1", valid: false, items: [] });
    expect((await decide(actionRequest({ action: "approve", submissionId: "s1" }), context)).status).toBe(422);
    expect(mocks.approve).not.toHaveBeenCalled();
    expect((await decide(actionRequest({ action: "revert", submissionId: "s1", note: "Thiếu tệp" }), context)).status).toBe(200);
    expect(mocks.revert).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), "t1", "Thiếu tệp", "s1");
  });

  it("uses the same filters for navigation counts and the paginated review queue", async () => {
    mocks.customers.mockResolvedValue([]);
    mocks.counts.mockResolvedValue({ review: 1 });
    mocks.pending.mockResolvedValue([{ id: "t1" }]);
    const query = "&period=2026-11&customerId=INTERNAL&q=thu";
    expect((await GET(request(`navigation${query}`))).status).toBe(200);
    const result = await GET(request(`review${query}&page=2&limit=1`));
    expect((await result.json()).data).toMatchObject({ items: [], pagination: { totalItems: 1, page: 2 } });
    const filters = { period: "2026-11", customerId: "INTERNAL", q: "thu" };
    expect(mocks.counts).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), expect.any(Object), filters);
    expect(mocks.pending).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), filters);
  });

  it("paginates job cards separately and keeps review targeting individual steps", async () => {
    const job = { id: "job1", stepProgress: { total: 3, done: 1 } };
    const pagination = { page: 2, limit: 1, totalPages: 2, totalItems: 2 };
    const query = "&groupBy=job&period=2026-11&customerId=INTERNAL";
    const filters = { period: "2026-11", customerId: "INTERNAL", q: undefined };
    mocks.customers.mockResolvedValue([]);
    mocks.counts.mockResolvedValue({ mine: 2 });
    mocks.jobs.mockResolvedValue({ items: [job], pagination });
    const list = await GET(request(`mine${query}&page=2&limit=1`));
    expect((await list.json()).data).toEqual({ items: [job], pagination });
    expect(mocks.jobs).toHaveBeenCalledWith(expect.any(Object), "mine", filters, 2, 1);
    expect(mocks.myWork).not.toHaveBeenCalled();
    await GET(request(`navigation${query}`));
    expect(mocks.counts).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), expect.any(Object), filters, true);
    mocks.pending.mockResolvedValue([{ id: "step1", canReview: true }]);
    const review = await GET(request(`review${query}`));
    expect((await review.json()).data.items).toEqual([{ id: "step1", canReview: true }]);
  });
});
