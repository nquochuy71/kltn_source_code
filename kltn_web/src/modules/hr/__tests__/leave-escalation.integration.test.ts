import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});
vi.mock("@/lib/actor", () => ({ requireActor: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { prisma } from "@/lib/db";
import { requireActor } from "@/lib/actor";
import { signMobileTokens } from "@/lib/mobile-auth";
import { runLeaveApprovalEscalations } from "../leave-escalation";
import { changeLeaveRequest, createMyLeaveRequest, decideLeaveRequest, getLeaveApprovalRequests, getLeaveRequestDetail } from "../leave-service";
import { saveLeaveTypeSettingAction } from "@/modules/timekeeping/configuration-actions";
import { GET as mobileApprovals } from "@/app/api/mobile/leave/approvals/route";
import { GET as mobileMine } from "@/app/api/mobile/leave/requests/route";
import { POST as mobileDecision } from "@/app/api/mobile/leave/requests/[id]/decision/route";
import { GET as mobileNotifications } from "@/app/api/mobile/notifications/route";
import { POST as cron } from "@/app/api/internal/cron/leave-approvals/route";

const databaseUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const prefix = `escalation-${randomUUID()}`;
const ids = Array.from({ length: 6 }, (_, index) => `${prefix}-${index}`);
const roles = ["ACCOUNTANT", "MANAGER", "MANAGER", "HR", "CEO", "MANAGER"] as const;
const actors: Actor[] = ids.map((userId, index) => ({ userId, role: roles[index], roles: [roles[index]] }));
const code = `ESC_${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
const date = "2032-05-18";
const hour = 3_600_000;
let initialized = false;
let seniorToken: string;

async function clearRequests() {
  const requests = await prisma.leaveRequest.findMany({ where: { userId: ids[0] }, select: { id: true } });
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: ids } }, { entityId: { in: requests.map(item => item.id) } }] } });
  await prisma.leaveRequest.deleteMany({ where: { userId: ids[0] } });
}
async function createRequest(age = 2 * hour) {
  const id = (await createMyLeaveRequest(actors[0], { leaveType: code, startDate: date, endDate: date, reason: "Synthetic approval escalation" })).data.id;
  const now = new Date();
  await prisma.leaveRequest.update({ where: { id }, data: { createdAt: new Date(now.getTime() - age) } });
  return { id, now };
}
const escalationNotifications = () => prisma.notification.findMany({ where: { userId: { in: ids }, dedupeKey: { startsWith: "leave-escalation:" } } });
const mobileRequest = (path: string, body?: unknown) => new Request(`http://localhost/api/mobile/${path}`, {
  method: body ? "POST" : "GET", headers: { authorization: `Bearer ${seniorToken}`, "content-type": "application/json" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

describe.skipIf(!databaseUrl)("leave approval escalation in PostgreSQL", () => {
  beforeAll(async () => {
    if (!databaseUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(databaseUrl).pathname)) throw new Error("Use an isolated kltn_mb_auth_* database");
    vi.stubEnv("MOBILE_PUSH_ENABLED", "false");
    vi.stubEnv("MOBILE_JWT_SECRET", `synthetic-escalation-${randomUUID()}`);
    vi.stubEnv("CRON_SECRET", `synthetic-cron-${randomUUID()}`);
    await prisma.user.createMany({ data: ids.map((id, index) => ({ id, name: `Synthetic Escalation ${index}`, email: `${id}@example.invalid`, passwordHash: "fixture-only", role: roles[index] })) });
    initialized = true;
    await prisma.employeeProfile.create({ data: { userId: ids[0], code: prefix, annualLeave: 0 } });
    await prisma.userPermissionOverride.createMany({ data: [1, 2, 3, 5].map(index => ({ userId: ids[index], permission: "hr.leave.approve", effect: "ALLOW" as const })) });
    await prisma.leaveTypeSetting.create({ data: { code, label: "Synthetic escalation leave", approvalMode: "EMPLOYEE_APPROVER", workCredit: 0, deductAnnualLeave: false } });
    await prisma.workCalendarException.create({ data: { date, name: prefix, type: "WORKING_DAY" } });
    seniorToken = (await signMobileTokens({ id: ids[2], email: `${ids[2]}@example.invalid`, role: "MANAGER" })).accessToken;
    vi.mocked(requireActor).mockResolvedValue(actors[4]);
  });

  beforeEach(async () => {
    await clearRequests();
    await prisma.user.updateMany({ where: { id: { in: ids } }, data: { active: true, deletedAt: null, supervisorId: null } });
    await prisma.user.update({ where: { id: ids[0] }, data: { supervisorId: ids[1] } });
    await prisma.user.update({ where: { id: ids[1] }, data: { supervisorId: ids[2] } });
    await prisma.user.update({ where: { id: ids[2] }, data: { supervisorId: ids[4] } });
    await prisma.user.update({ where: { id: ids[3] }, data: { supervisorId: ids[4] } });
    await prisma.userPermissionOverride.updateMany({ where: { userId: ids[2] }, data: { effect: "ALLOW" } });
    await prisma.leaveTypeSetting.update({ where: { code }, data: { approvalMode: "EMPLOYEE_APPROVER", escalationAfterHours: 2, timeOffOfficerId: null } });
  });

  afterAll(async () => {
    try {
      if (initialized) {
        await clearRequests();
        await prisma.leaveTypeSetting.deleteMany({ where: { code } });
        await prisma.workCalendarException.deleteMany({ where: { name: prefix } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
    } finally { await prisma.$disconnect(); vi.unstubAllEnvs(); }
  });

  it("only notifies the assigned reviewer initially and grants no senior authority before two hours", async () => {
    const { id, now } = await createRequest(2 * hour - 1);
    expect(await prisma.notification.findMany({ where: { userId: ids[2] } })).toHaveLength(0);
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 0, failed: 0 });
    expect(await escalationNotifications()).toHaveLength(0);
    expect((await getLeaveApprovalRequests(actors[2])).data.requests.some(item => item.id === id)).toBe(false);
    await expect(decideLeaveRequest(actors[2], { requestId: id, status: "APPROVED" })).rejects.toThrow("đang chờ người duyệt");
  });

  it("grants both reviewers authority exactly at the deadline and notifies the senior once", async () => {
    const { id, now } = await createRequest();
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 1, failed: 0 });
    await runLeaveApprovalEscalations(new Date(now.getTime() + 2 * hour));
    const [notice] = await escalationNotifications();
    expect(await escalationNotifications()).toHaveLength(1);
    expect(notice).toMatchObject({ userId: ids[2], entityId: id, entityType: "LeaveRequest", type: "LEAVE_REQUEST" });
    expect(notice.title).toContain("Synthetic Escalation 0");
    expect(notice.body).toContain("Synthetic approval escalation");
    for (const index of [1, 2]) expect((await getLeaveRequestDetail(actors[index], id)).canApprove).toBe(true);
    await expect(getLeaveRequestDetail(actors[5], id)).rejects.toThrow("không còn quyền");
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "leave.request.escalated" } })).toBe(1);
  });

  it("lets only one of two concurrent decisions finish", async () => {
    const { id, now } = await createRequest();
    await runLeaveApprovalEscalations(now);
    const decisions = await Promise.allSettled([1, 2].map(index => decideLeaveRequest(actors[index], { requestId: id, status: "APPROVED" })));
    expect(decisions.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect(decisions.filter(item => item.status === "rejected")).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "leave.request.approved" } })).toBe(1);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).status).toBe("APPROVED");
  });

  it("deduplicates concurrent scheduler runs", async () => {
    const { now } = await createRequest();
    const results = await Promise.all([runLeaveApprovalEscalations(now), runLeaveApprovalEscalations(now)]);
    expect(results.reduce((sum, item) => sum + item.escalated, 0)).toBe(1);
    expect(results.reduce((sum, item) => sum + item.failed, 0)).toBe(0);
    expect(await escalationNotifications()).toHaveLength(1);
  });

  it("queues the escalated notification for push when push delivery is enabled", async () => {
    const { now } = await createRequest();
    vi.stubEnv("MOBILE_PUSH_ENABLED", "true");
    try {
      expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 1, failed: 0 });
      expect((await escalationNotifications())[0].pushPending).toBe(true);
    } finally { vi.stubEnv("MOBILE_PUSH_ENABLED", "false"); }
  });

  it.each(["APPROVED", "REJECTED", "WITHDRAWN", "CANCELLED", "CANCEL_REQUESTED"] as const)("never escalates a request in %s", async status => {
    const { id, now } = await createRequest();
    await prisma.leaveRequest.update({ where: { id }, data: { status } });
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 0, failed: 0 });
    expect(await escalationNotifications()).toHaveLength(0);
  });

  it("rechecks status after waiting for the same employee lock as a withdrawal", async () => {
    const { id, now } = await createRequest();
    let release!: () => void;
    let locked!: () => void;
    const ready = new Promise<void>(resolve => { locked = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const withdrawal = prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${ids[0]} FOR NO KEY UPDATE`;
      locked(); await gate;
      await tx.leaveRequest.update({ where: { id }, data: { status: "WITHDRAWN" } });
    });
    await ready;
    const job = runLeaveApprovalEscalations(now);
    release(); await withdrawal;
    expect(await job).toMatchObject({ escalated: 0, failed: 0 });
    expect(await escalationNotifications()).toHaveLength(0);
  });

  it("counts two continuous hours across the evening and midnight", async () => {
    const { id } = await createRequest();
    await prisma.leaveRequest.update({ where: { id }, data: { createdAt: new Date("2032-05-17T23:30:00+07:00") } });
    expect(await runLeaveApprovalEscalations(new Date("2032-05-18T01:30:00+07:00"))).toMatchObject({ escalated: 1, failed: 0 });
  });

  it("keeps the original timeout snapshot after changing the type to a minute-based duration", async () => {
    const { id, now } = await createRequest(1.5 * hour);
    const config = { code, label: "Synthetic escalation leave", deductAnnualLeave: false, workCredit: 0,
      approvalMode: "EMPLOYEE_APPROVER" as const, timeOffOfficerId: null, isActive: true, displayOrder: 100 };
    expect((await saveLeaveTypeSettingAction({ ...config, escalationAfterHours: 0.5 })).success).toBe(true);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).escalationAfterHours).toBe(2);
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 0, failed: 0 });
    await changeLeaveRequest(actors[0], { requestId: id, action: "WITHDRAW", reason: "Synthetic withdrawal" });
    const second = await createRequest(0.5 * hour);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id: second.id } })).escalationAfterHours).toBe(0.5);
    expect(await runLeaveApprovalEscalations(second.now)).toMatchObject({ escalated: 1, failed: 0 });
    expect((await saveLeaveTypeSettingAction({ ...config, escalationAfterHours: 0 })).success).toBe(false);
  });

  it.each([1, 15, 30, 60, 90, 121, 1440, 5999])("escalates a %i-minute policy exactly at its deadline", async minutes => {
    const config = { code, label: "Synthetic duration policy", deductAnnualLeave: false, workCredit: 0,
      approvalMode: "EMPLOYEE_APPROVER" as const, isActive: true, displayOrder: 100, escalationAfterHours: minutes / 60 };
    expect((await saveLeaveTypeSettingAction(config)).success).toBe(true);
    const duration = minutes * 60_000, { id, now } = await createRequest(duration - 1);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).escalationAfterHours).toBeCloseTo(minutes / 60);
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 0, failed: 0 });
    expect(await escalationNotifications()).toHaveLength(0);
    expect(await runLeaveApprovalEscalations(new Date(now.getTime() + 1))).toMatchObject({ escalated: 1, failed: 0 });
    const [notice] = await escalationNotifications();
    expect(notice.entityId).toBe(id);
    const label = [Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} giờ` : "", minutes % 60 ? `${minutes % 60} phút` : ""].filter(Boolean).join(" ");
    expect(notice.body).toContain(`Chưa được duyệt sau ${label};`);
    expect((await getLeaveRequestDetail(actors[2], id)).canApprove).toBe(true);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1 / 120, 100])("rejects invalid or sub-minute escalation duration %s", async escalationAfterHours => {
    const result = await saveLeaveTypeSettingAction({ code, label: "Invalid duration", deductAnnualLeave: false, workCredit: 0,
      approvalMode: "EMPLOYEE_APPROVER", isActive: true, displayOrder: 100, escalationAfterHours });
    expect(result.success).toBe(false);
    expect((await prisma.leaveTypeSetting.findUniqueOrThrow({ where: { code } })).escalationAfterHours).toBe(2);
  });

  it("skips an inactive or unauthorized senior and uses the next eligible ancestor", async () => {
    const { id, now } = await createRequest();
    await prisma.user.update({ where: { id: ids[2] }, data: { active: false } });
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 1, failed: 0 });
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).escalatedApproverId).toBe(ids[4]);
  });

  it("does not grant permission to an ancestor whose approval permission was revoked", async () => {
    const { id, now } = await createRequest();
    await prisma.userPermissionOverride.updateMany({ where: { userId: ids[2] }, data: { effect: "DENY" } });
    await runLeaveApprovalEscalations(now);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).escalatedApproverId).toBe(ids[4]);
    expect((await escalationNotifications())[0].userId).toBe(ids[4]);
  });

  it("never chooses an unrelated reviewer or lets the requester approve themselves", async () => {
    const { id, now } = await createRequest();
    await prisma.user.update({ where: { id: ids[1] }, data: { supervisorId: ids[0] } });
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 0, failed: 0 });
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).escalatedApproverId).toBeNull();
    expect(await escalationNotifications()).toHaveLength(0);
  });

  it("terminates safely for a cyclic reporting line", async () => {
    const { now } = await createRequest();
    await prisma.user.update({ where: { id: ids[2] }, data: { supervisorId: ids[1], active: false } });
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ escalated: 0, failed: 0 });
  });

  it("preserves the second-step escalation of a historical request", async () => {
    const { id, now } = await createRequest();
    await prisma.leaveRequest.update({ where: { id }, data: { approvalMode: "BOTH", timeOffOfficerId: ids[3] } });
    await runLeaveApprovalEscalations(now);
    await decideLeaveRequest(actors[2], { requestId: id, status: "APPROVED" });
    const second = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
    expect(second).toMatchObject({ status: "PENDING", assignedApproverId: ids[3], firstApprovedById: ids[2], escalatedAt: null, escalatedApproverId: null });
    await expect(decideLeaveRequest(actors[2], { requestId: id, status: "APPROVED" })).rejects.toThrow("đang chờ người duyệt");
    expect(await runLeaveApprovalEscalations(new Date(second.firstApprovedAt!.getTime() + 2 * hour - 1))).toMatchObject({ escalated: 0, failed: 0 });
    expect(await runLeaveApprovalEscalations(new Date(second.firstApprovedAt!.getTime() + 2 * hour))).toMatchObject({ escalated: 1, failed: 0 });
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).escalatedApproverId).toBe(ids[4]);
    await decideLeaveRequest(actors[4], { requestId: id, status: "APPROVED" });
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).status).toBe("APPROVED");
    expect(await escalationNotifications()).toHaveLength(2);
  });

  it("does not let simultaneous clicks consume a historical second approval", async () => {
    const { id, now } = await createRequest();
    await prisma.leaveRequest.update({ where: { id }, data: { approvalMode: "BOTH", timeOffOfficerId: ids[2] } });
    await runLeaveApprovalEscalations(now);
    const decisions = await Promise.allSettled([1, 2].map(index => decideLeaveRequest(actors[index], { requestId: id, status: "APPROVED" })));
    expect(decisions.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING");
  });

  it("does not starve a due request behind a full batch of requests that are not due yet", async () => {
    const { id, now } = await createRequest(hour);
    await prisma.leaveRequest.update({ where: { id }, data: { escalationAfterHours: 1 } });
    await prisma.leaveRequest.createMany({ data: Array.from({ length: 500 }, () => ({
      userId: ids[0], assignedApproverId: ids[1], approvalMode: "EMPLOYEE_APPROVER" as const,
      startDate: new Date(date), endDate: new Date(date), reason: "Synthetic scheduler pagination", leaveTypeCode: code,
      createdAt: new Date(now.getTime() - 1.5 * hour), escalationAfterHours: 2,
    })) });
    expect(await runLeaveApprovalEscalations(now)).toMatchObject({ scanned: 501, escalated: 1, failed: 0 });
    expect((await escalationNotifications())[0].entityId).toBe(id);
  }, 30000);

  it("shows the escalated request and quick approval through actual Bearer mobile endpoints", async () => {
    const { id, now } = await createRequest();
    const before = await mobileApprovals(mobileRequest("leave/approvals"));
    expect((await before.json()).data.requests).toHaveLength(0);
    await runLeaveApprovalEscalations(now);
    const list = await mobileApprovals(mobileRequest("leave/approvals"));
    const body = await list.json();
    expect(body.data.requests).toEqual(expect.arrayContaining([expect.objectContaining({ id, escalatedApproverId: ids[2] })]));
    const context = await mobileMine(mobileRequest("leave/requests"));
    expect((await context.json()).data).toMatchObject({ canApprove: true, approvalPending: 1 });
    const notifications = await mobileNotifications(mobileRequest("notifications"));
    const notice = (await notifications.json()).data.items.find((item: { entityId: string }) => item.entityId === id);
    expect(notice.leaveRequest).toMatchObject({ canApprove: true, request: { id, escalatedApproverName: "Synthetic Escalation 2" } });
    const response = await mobileDecision(mobileRequest(`leave/requests/${id}/decision`, { status: "APPROVED", expectedUpdatedAt: notice.leaveRequest.updatedAt }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(200);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).approverId).toBe(ids[2]);
  });

  it("protects the scheduler endpoint with the cron secret", async () => {
    expect((await cron(new Request("http://localhost/api/internal/cron/leave-approvals", { method: "POST" }))).status).toBe(401);
    await createRequest(3 * hour);
    const response = await cron(new Request("http://localhost/api/internal/cron/leave-approvals", { method: "POST", headers: { "x-cron-secret": process.env.CRON_SECRET! } }));
    expect(response.status).toBe(200);
    expect((await response.json()).data.escalated).toBe(1);
  });
});
