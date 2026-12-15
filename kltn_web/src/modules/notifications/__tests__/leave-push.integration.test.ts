import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});
import { prisma } from "@/lib/db";
import { createMyLeaveRequest, decideLeaveRequest, changeLeaveRequest, getLeaveRequestDetail } from "@/modules/hr/leave-service";
import { mobileNotificationDtos } from "../mobile-notifications";
import { createLeaveAllocations, decideLeaveAllocation } from "@/modules/hr/leave-allocation-service";
import { dispatchMobilePushes } from "../push-delivery";
import { signMobileTokens } from "@/lib/mobile-auth";
import { GET as readMobileRequest } from "@/app/api/mobile/leave/requests/[id]/route";
import { POST as changeMobileRequest } from "@/app/api/mobile/leave/requests/[id]/change/route";

const databaseUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const ids = [randomUUID(), randomUUID(), randomUUID()];
const actors: Actor[] = ids.map((userId, index) => ({ userId, role: index ? "CEO" : "ACCOUNTANT", roles: [index ? "CEO" : "ACCOUNTANT"] }));
const suffix = randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
const single = `PUSH_SINGLE_${suffix}`, both = `PUSH_BOTH_${suffix}`, allocated = `PUSH_ALLOC_${suffix}`;
const projectId = randomUUID();
let initialized = false;

const createRequest = async (leaveType = single, historical = false) => {
  const id = (await createMyLeaveRequest(actors[0], { leaveType, startDate: "2031-05-13", endDate: "2031-05-13", reason: "Synthetic push regression" })).data.id;
  if (historical) {
    const type = await prisma.leaveTypeSetting.findUniqueOrThrow({ where: { code: leaveType } });
    await prisma.leaveRequest.update({ where: { id }, data: { approvalMode: "BOTH", timeOffOfficerId: type.timeOffOfficerId } });
  }
  return id;
};
const notices = () => prisma.notification.findMany({ where: { userId: { in: ids } }, orderBy: { createdAt: "asc" } });
const allocationInput = () => ({ requestId: randomUUID(), userIds: [ids[0]], leaveTypeCode: allocated,
  name: "Synthetic allocation", type: "REGULAR" as const, days: 2, startDate: "2031-01-01", endDate: null, planId: null });

describe.skipIf(!databaseUrl)("leave notifications reach the push outbox in the business transaction", () => {
  beforeAll(async () => {
    if (!databaseUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(databaseUrl).pathname)) throw new Error("Use an isolated kltn_mb_auth_* database");
    await prisma.user.createMany({ data: actors.map((actor, index) => ({ id: actor.userId,
      name: `Synthetic Push ${index}`, email: `${actor.userId}@push-fixture.test`, passwordHash: "fixture-only", role: actor.role })) });
    initialized = true;
    await prisma.user.update({ where: { id: ids[0] }, data: { supervisorId: ids[1] } });
    await prisma.employeeProfile.create({ data: { userId: ids[0], code: `PUSH-${suffix}`, annualLeave: 0 } });
    await prisma.leaveTypeSetting.createMany({ data: [
      { code: single, label: "Synthetic single approval", approvalMode: "EMPLOYEE_APPROVER" },
      { code: both, label: "Synthetic double approval", approvalMode: "BOTH", timeOffOfficerId: ids[2] },
      { code: allocated, label: "Synthetic allocation type", deductAnnualLeave: true, employeeAllocationRequests: true, timeOffOfficerId: ids[2] },
    ] });
  });
  beforeEach(async () => {
    vi.stubEnv("MOBILE_PUSH_ENABLED", "true"); vi.stubEnv("EXPO_PUSH_PROJECT_ID", projectId);
    vi.stubEnv("MOBILE_JWT_SECRET", `synthetic-leave-detail-${suffix}`);
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.leaveRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.leaveAllocation.deleteMany({ where: { userId: { in: ids } } });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  afterAll(async () => {
    try {
      if (initialized) {
        await prisma.leaveRequest.deleteMany({ where: { userId: { in: ids } } });
        await prisma.leaveAllocation.deleteMany({ where: { userId: { in: ids } } });
        await prisma.leaveTypeSetting.deleteMany({ where: { code: { in: [single, both, allocated] } } });
        await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
    } finally { await prisma.$disconnect(); }
  });

  it.each([true, false])("retains submission in-app and sets pushPending only when enabled=%s", async enabled => {
    vi.stubEnv("MOBILE_PUSH_ENABLED", String(enabled));
    const id = await createRequest();
    expect(await notices()).toEqual([expect.objectContaining({ entityId: id, userId: ids[1], pushPending: enabled })]);
  });

  it("retains historical two-step approval, result and cancellation notices", async () => {
    const id = await createRequest(both, true);
    await decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED" });
    expect((await notices()).map(row => row.userId).sort()).toEqual([ids[1], ids[2], ids[0]].sort());
    await decideLeaveRequest(actors[2], { requestId: id, status: "APPROVED" });
    await changeLeaveRequest(actors[0], { requestId: id, action: "REQUEST_CANCEL", reason: "Synthetic cancel" });
    await changeLeaveRequest(actors[2], { requestId: id, action: "APPROVE_CANCEL" });
    const rows = await notices();
    expect(rows).toHaveLength(6);
    expect(rows.every(row => row.pushPending && row.entityId === id)).toBe(true);
  });

  it.each(["WITHDRAW", "REJECTED"] as const)("queues the %s result for its recipient", async action => {
    const id = await createRequest();
    if (action === "WITHDRAW") await changeLeaveRequest(actors[0], { requestId: id, action, reason: "Synthetic withdrawal" });
    else await decideLeaveRequest(actors[1], { requestId: id, status: action, rejectReason: "Synthetic rejection" });
    const rows = await notices();
    expect(rows).toHaveLength(2); expect(rows.every(row => row.pushPending)).toBe(true);
    expect(rows).toContainEqual(expect.objectContaining({ userId: action === "WITHDRAW" ? ids[1] : ids[0], entityId: id }));
  });

  it.each([true, false])("queues the allocation result only when enabled=%s", async enabled => {
    vi.stubEnv("MOBILE_PUSH_ENABLED", String(enabled));
    const { ids: allocations } = await createLeaveAllocations(actors[0], allocationInput());
    await decideLeaveAllocation(actors[2], { id: allocations[0], revision: 1, status: "APPROVED" });
    const rows = await notices();
    expect(rows).toHaveLength(1); expect(rows.every(row => row.pushPending === enabled)).toBe(true);
    expect(rows.map(row => row.userId)).toEqual([ids[0]]);
  });

  it("dispatches a newly submitted leave request to its registered reviewer (mock provider)", async () => {
    const session = await prisma.mobileSession.create({ data: { userId: ids[1], refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
    const token = `ExpoPushToken[${randomUUID()}]`;
    await prisma.mobilePushDevice.create({ data: { userId: ids[1], sessionId: session.id, installationId: randomUUID(), token, projectId, platform: "android" } });
    const send = vi.fn().mockResolvedValue(Response.json({ data: [{ status: "ok", id: "fixture-ticket" }] }));
    vi.stubGlobal("fetch", send);
    const id = await createRequest();
    // A newly materialized job's DB timestamp can follow the first worker tick's
    // cutoff. Run the next tick as well, and verify it is delivered only once.
    const first = await dispatchMobilePushes();
    const second = await dispatchMobilePushes();
    expect(first.enqueueFailures + second.enqueueFailures).toBe(0);
    expect(first.processed + second.processed).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(send.mock.calls[0][1].body);
    const notice = await prisma.notification.findFirstOrThrow({ where: { entityId: id } });
    expect(payload).toEqual([expect.objectContaining({ to: token,
      title: "Synthetic Push 0 gửi đơn nghỉ phép cần duyệt",
      body: "Synthetic single approval · 1 ngày · Cả ngày · 13/05/2031",
      data: { notificationId: notice.id, recipientId: ids[1] } })]);
    expect(await prisma.mobilePushDelivery.findFirst({ where: { notificationId: notice.id } })).toMatchObject({ status: "RECEIPT" });
  });

  it("identifies the sender and reviewer in the in-app and push titles", async () => {
    const id = await createRequest();
    expect((await notices())[0].title).toContain("Synthetic Push 0");
    await decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED" });
    const result = (await notices()).find(row => row.userId === ids[0]);
    expect(result?.title).toContain("Synthetic Push 1");
  });

  it("returns the exact request, full decision context and current reviewer rights", async () => {
    const id = await createRequest();
    const reviewer = await getLeaveRequestDetail(actors[1], id);
    expect(reviewer).toMatchObject({ canApprove: true, canReviewCancellation: false, canWithdraw: false, canRequestCancellation: false,
      request: { id, userName: "Synthetic Push 0", reason: "Synthetic push regression", startDate: "2031-05-13", endDate: "2031-05-13", totalDays: 1, assignedApproverName: "Synthetic Push 1" } });
    expect(reviewer.updatedAt).toBe((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).updatedAt.toISOString());
    expect(await getLeaveRequestDetail(actors[0], id)).toMatchObject({ canApprove: false, canWithdraw: true, canRequestCancellation: false });
    await expect(getLeaveRequestDetail(actors[2], id)).rejects.toThrow("không còn quyền");
  });

  it.each(["PENDING", "APPROVED", "CANCEL_REQUESTED", "CANCELLED", "REJECTED", "WITHDRAWN"] as const)("grants owner detail actions only for the current %s state", async status => {
    const id = await createRequest();
    await prisma.leaveRequest.update({ where: { id }, data: { status } });
    expect(await getLeaveRequestDetail(actors[0], id)).toMatchObject({ canWithdraw: status === "PENDING", canRequestCancellation: status === "APPROVED" });
    expect(await getLeaveRequestDetail(actors[1], id)).toMatchObject({ canWithdraw: false, canRequestCancellation: false });
  });

  it("lets the mobile owner withdraw from detail, rejects outsiders and stale duplicate changes", async () => {
    const id = await createRequest();
    const request = async (user: number, action?: string, reason?: string) => {
      const actor = actors[user];
      const token = (await signMobileTokens({ id: actor.userId, email: `${actor.userId}@push-fixture.test`, role: actor.role })).accessToken;
      return new Request(`http://localhost/api/mobile/leave/requests/${id}`, {
        method: action ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(action ? { body: JSON.stringify({ action, reason }) } : {}),
      });
    };
    const params = { params: Promise.resolve({ id }) };
    const detail = await readMobileRequest(await request(0), params);
    expect(detail.status).toBe(200);
    expect((await detail.json()).data).toMatchObject({ canWithdraw: true, canRequestCancellation: false });
    expect((await changeMobileRequest(await request(2, "WITHDRAW", "Synthetic outsider"), params)).status).toBe(403);
    expect((await changeMobileRequest(await request(0, "WITHDRAW", "  "), params)).status).toBe(422);
    expect((await changeMobileRequest(await request(0, "WITHDRAW", "Synthetic owner withdrawal"), params)).status).toBe(200);
    expect((await changeMobileRequest(await request(0, "WITHDRAW", "Synthetic duplicate"), params)).status).toBe(409);
    expect(await getLeaveRequestDetail(actors[0], id)).toMatchObject({ canWithdraw: false, canRequestCancellation: false, request: { status: "WITHDRAWN" } });
  });

  it("exposes cancellation from the owner's result notification and waits for reviewer approval", async () => {
    const id = await createRequest();
    await decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED" });
    const resultNotice = (await notices()).find(row => row.userId === ids[0])!;
    expect((await mobileNotificationDtos(ids[0], [resultNotice]))[0].leaveRequest)
      .toMatchObject({ canWithdraw: false, canRequestCancellation: true, request: { id, status: "APPROVED" } });
    await expect(changeLeaveRequest(actors[1], { requestId: id, action: "REQUEST_CANCEL", reason: "Synthetic other owner" })).rejects.toMatchObject({ httpStatus: 403 });
    await changeLeaveRequest(actors[0], { requestId: id, action: "REQUEST_CANCEL", reason: "Synthetic owner cancellation" });
    expect(await getLeaveRequestDetail(actors[0], id))
      .toMatchObject({ canWithdraw: false, canRequestCancellation: false, request: { status: "CANCEL_REQUESTED", cancelledAt: null } });
    expect(await getLeaveRequestDetail(actors[1], id)).toMatchObject({ canReviewCancellation: true, canWithdraw: false, canRequestCancellation: false });
    await changeLeaveRequest(actors[1], { requestId: id, action: "APPROVE_CANCEL" });
    expect((await getLeaveRequestDetail(actors[0], id)).request.status).toBe("CANCELLED");
  });

  it("enriches only leave records visible to the notification recipient", async () => {
    const id = await createRequest();
    const notice = (await notices())[0];
    expect((await mobileNotificationDtos(ids[1], [notice]))[0]).toMatchObject({ entityId: id, leaveRequest: { canApprove: true, request: { id, userName: "Synthetic Push 0" } } });
    expect((await mobileNotificationDtos(ids[2], [notice]))[0].leaveRequest).toBeNull();
  });

  it("hides quick approval after the request has already been processed", async () => {
    const id = await createRequest();
    const notice = (await notices())[0];
    await decideLeaveRequest(actors[1], { requestId: id, status: "REJECTED", rejectReason: "Synthetic refusal" });
    expect((await mobileNotificationDtos(ids[1], [notice]))[0].leaveRequest).toMatchObject({ canApprove: false, request: { status: "REJECTED", approverName: "Synthetic Push 1" } });
  });

  it("does not replay a stale quick approval into the second step even for the same reviewer", async () => {
    await prisma.leaveTypeSetting.update({ where: { code: both }, data: { timeOffOfficerId: ids[1] } });
    try {
      const id = await createRequest(both, true);
      const before = await getLeaveRequestDetail(actors[1], id);
      await decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED", expectedUpdatedAt: before.updatedAt });
      await expect(decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED", expectedUpdatedAt: before.updatedAt })).rejects.toThrow("Đơn đã thay đổi");
      const after = await getLeaveRequestDetail(actors[1], id);
      expect(after).toMatchObject({ canApprove: true, request: { status: "PENDING", firstApprovedByName: "Synthetic Push 1" } });
      expect(await notices()).toHaveLength(3);
      await decideLeaveRequest(actors[1], { requestId: id, status: "APPROVED", expectedUpdatedAt: after.updatedAt });
      expect((await getLeaveRequestDetail(actors[0], id)).request.status).toBe("APPROVED");
    } finally { await prisma.leaveTypeSetting.update({ where: { code: both }, data: { timeOffOfficerId: ids[2] } }); }
  });
});
