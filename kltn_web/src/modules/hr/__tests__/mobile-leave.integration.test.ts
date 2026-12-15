import { randomUUID } from "node:crypto";
import { mkdtemp, rmdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});
import { prisma } from "@/lib/db";
import { signMobileTokens, revokeMobileSession } from "@/lib/mobile-auth";
import { getAnnualBalances } from "../leave-balances";
import { POST as change } from "@/app/api/mobile/leave/requests/[id]/change/route";
import { GET as mine, POST as create, OPTIONS } from "@/app/api/mobile/leave/requests/route";
import { GET as approvals } from "@/app/api/mobile/leave/approvals/route";
import { POST as decide } from "@/app/api/mobile/leave/requests/[id]/decision/route";
import { GET as listDrafts } from "@/app/api/mobile/leave/drafts/route";
import { GET as readDraft, PUT as saveDraft, DELETE as deleteDraft } from "@/app/api/mobile/leave/drafts/[id]/route";
import { POST as upload } from "@/app/api/mobile/leave/drafts/[id]/attachments/route";
import { GET as download, DELETE as removeFile } from "@/app/api/mobile/leave/attachments/[id]/route";
import { GET as preview } from "@/app/api/mobile/leave/preview/route";
import { deleteFile } from "@/lib/storage";
import { buildMonthlyTimesheet } from "@/modules/timekeeping/monthly-timesheet-service";

const testUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const prefix = "mob-leave-" + randomUUID();
const ids = Array.from({ length: 6 }, (_, index) => `${prefix}-${index}`);
const type = "MOB_LEAVE_ANNUAL", auto = "MOB_LEAVE_AUTO", inactive = "MOB_LEAVE_INACTIVE";
const dates = ["2031-05-12", "2031-05-13", "2031-05-14"];
const departmentIds = [prefix + "-department-a", prefix + "-department-b"];
let tokens: Awaited<ReturnType<typeof signMobileTokens>>[];
let storageDirectory: string;
const request = (path: string, user = 0, body?: unknown) => new Request("http://localhost/api/mobile/leave/" + path, {
  method: body === undefined ? "GET" : "POST",
  headers: { authorization: "Bearer " + tokens[user].accessToken, "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const input = (overrides = {}) => ({ leaveType: type, startDate: dates[1], endDate: dates[1], reason: "Synthetic leave request", ...overrides });
const decision = (id: string, user = 1, body: unknown = { status: "APPROVED" }) => decide(request("requests/decision", user, body), { params: Promise.resolve({ id }) });
async function createId(user = 0, overrides = {}) {
  const response = await create(request("requests", user, input(overrides)));
  expect(response.status).toBe(201);
  return (await response.json()).data.id as string;
}
async function clearRequests() {
  const files = await prisma.leaveAttachment.findMany({ where: { draft: { userId: { in: ids } } }, select: { storageKey: true } });
  await Promise.all(files.map(file => deleteFile(file.storageKey)));
  await prisma.leaveDraft.deleteMany({ where: { userId: { in: ids } } });
  await prisma.timekeepingLog.deleteMany({ where: { userId: { in: ids } } });
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
  await prisma.leaveRequest.deleteMany({ where: { userId: { in: ids } } });
  await prisma.leaveAnnualBalance.deleteMany({ where: { userId: { in: ids } } });
}

describe.skipIf(!testUrl)("mobile leave using real PostgreSQL, Bearer sessions and RBAC", () => {
  beforeAll(async () => {
    if (!testUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(testUrl).pathname)) throw new Error("Use isolated kltn_mb_auth_* database");
    vi.stubEnv("MOBILE_JWT_SECRET", "leave-test-" + randomUUID());
    storageDirectory = await mkdtemp(join(process.cwd(), ".leave-test-"));
    vi.stubEnv("STORAGE_DRIVER", "local"); vi.stubEnv("STORAGE_LOCAL_DIR", relative(process.cwd(), storageDirectory));
    await prisma.user.createMany({ data: ids.map((id, i) => ({
      id, email: `${id}@example.invalid`, name: `Synthetic Leave ${i}`, passwordHash: "unused",
      role: i === 1 ? "MANAGER" : i === 3 ? "CEO" : "ACCOUNTANT",
    })) });
    await prisma.user.update({ where: { id: ids[0] }, data: { supervisorId: ids[1] } });
    await prisma.user.update({ where: { id: ids[4] }, data: { supervisorId: ids[0] } });
    await prisma.employeeProfile.createMany({ data: ids.map(id => ({ userId: id, code: id, annualLeave: 12, leaveUsed: 0 })) });
    await prisma.department.createMany({ data: departmentIds.map((id, index) => ({ id, code: id, name: prefix + " Department " + index })) });
    await prisma.user.updateMany({ where: { id: { in: [ids[0], ids[4]] } }, data: { departmentId: departmentIds[0] } });
    await prisma.user.update({ where: { id: ids[2] }, data: { departmentId: departmentIds[1] } });
    await prisma.userPermissionOverride.create({ data: { userId: ids[1], permission: "hr.leave.approve", effect: "ALLOW" } });
    await prisma.userPermissionOverride.create({ data: { userId: ids[0], permission: "hr.leave.approve", effect: "DENY" } });
    await prisma.leaveTypeSetting.createMany({ data: [
      { code: type, label: "Synthetic annual leave", deductAnnualLeave: true, workCredit: 1 },
      { code: auto, label: "Synthetic automatic leave", requiresApproval: false },
      { code: inactive, label: "Synthetic inactive leave", isActive: false },
    ] });
    await prisma.workCalendarException.createMany({ data: dates.map((date, index) => ({ date, name: prefix, type: index === 0 ? "COMPANY_OFF" : "WORKING_DAY" })) });
    tokens = await Promise.all(ids.map((id, i) => signMobileTokens({ id, email: `${id}@example.invalid`, role: i === 1 ? "MANAGER" : i === 3 ? "CEO" : "ACCOUNTANT" })));
  });
  beforeEach(async () => {
    await clearRequests();
    await prisma.employeeProfile.updateMany({ where: { userId: { in: ids } }, data: { leaveUsed: 0 } });
    await prisma.user.update({ where: { id: ids[0] }, data: { active: true } });
    await prisma.user.update({ where: { id: ids[5] }, data: { role: "ACCOUNTANT", active: true } });
    await prisma.userPermissionOverride.deleteMany({ where: { userId: ids[5], permission: "hr.leave.approve" } });
    await prisma.userPermissionOverride.upsert({
      where: { userId_permission: { userId: ids[1], permission: "hr.leave.approve" } },
      create: { userId: ids[1], permission: "hr.leave.approve", effect: "ALLOW" }, update: { effect: "ALLOW" },
    });
  });
  afterAll(async () => {
    await clearRequests();
    await prisma.workCalendarException.deleteMany({ where: { name: prefix } });
    await prisma.leaveTypeSetting.deleteMany({ where: { code: { in: [type, auto, inactive] } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.department.deleteMany({ where: { id: { in: departmentIds } } });
    await prisma.$disconnect();
    if (storageDirectory) { await rmdir(join(storageDirectory, "leave-evidence")).catch(() => {}); await rmdir(storageDirectory); }
    vi.unstubAllEnvs();
  });

  it("requires active Bearer authentication for listing, creation and decisions", async () => {
    const unauth = () => new Request("http://localhost/api/mobile/leave", { method: "POST", body: "{}" });
    expect((await mine(unauth())).status).toBe(401);
    expect((await approvals(unauth())).status).toBe(401);
    expect((await create(unauth())).status).toBe(401);
    expect((await decide(unauth(), { params: Promise.resolve({ id: "unknown" }) })).status).toBe(401);
    expect((await OPTIONS()).status).toBe(204);
  });
  it("creates only for the authenticated owner, counts business calendar days and audits", async () => {
    const id = await createId(0, { startDate: dates[0], endDate: dates[1] });
    const row = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
    expect(row.userId).toBe(ids[0]); expect(row.daysCount).toBe(1); expect(row.status).toBe("PENDING");
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "leave.request.create", userId: ids[0] } })).toBe(1);
    expect((await create(request("requests", 0, input({ userId: ids[2] })))).status).toBe(422);
  });
  it("rejects malformed JSON, invalid dates, reversed ranges and short reasons", async () => {
    for (const invalid of [{ startDate: "2031-02-30" }, { endDate: dates[0] }, { endDate: "2033-01-01" }, { reason: "ab" }, { leaveType: inactive }, { leaveType: "MISSING_TYPE" }]) {
      expect((await create(request("requests", 0, input(invalid)))).status).toBe(422);
    }
    const broken = new Request("http://localhost/api/mobile/leave", { method: "POST", headers: { authorization: "Bearer " + tokens[0].accessToken }, body: "{" });
    expect((await create(broken)).status).toBe(400);
    expect((await create(request("requests", 0, input({ startDate: dates[0], endDate: dates[0] })))).status).toBe(422);
  });
  it("reserves pending annual leave and prevents overlapping requests", async () => {
    await prisma.leaveAnnualBalance.create({ data: { userId: ids[0], year: 2031, allocated: 12, openingUsed: 11 } });
    await createId();
    expect((await create(request("requests", 0, input()))).status).toBe(409);
    expect((await create(request("requests", 0, input({ startDate: dates[2], endDate: dates[2] })))).status).toBe(422);
  });
  it("supports configured automatic approval without requiring manager intervention", async () => {
    const id = await createId(0, { leaveType: auto });
    const row = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("APPROVED"); expect(row.approverId).toBeNull();
    expect((await decision(id)).status).toBe(409);
  });
  it("paginates only the owner's requests with global counts and dynamic capabilities", async () => {
    await createId(); await createId(0, { startDate: dates[2], endDate: dates[2] }); await createId(2);
    const response = await mine(request("requests?limit=1&page=1"));
    const data = (await response.json()).data;
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(data.requests.map((row: { userId: string }) => row.userId)).toEqual([ids[0]]);
    expect(data.counts).toEqual({ total: 2, pending: 2, approved: 0, rejected: 0, withdrawn: 0, cancel_requested: 0, cancelled: 0 });
    expect(data.pagination).toEqual({ page: 1, limit: 1, totalItems: 2, hasMore: true });
    const next = (await (await mine(request("requests?limit=1&page=2"))).json()).data;
    expect(next.requests).toHaveLength(1); expect(next.requests[0].id).not.toBe(data.requests[0].id);
    expect(next.pagination.hasMore).toBe(false);
    expect(data.canApprove).toBe(false); expect(data.leaveTypes.some((row: { code: string }) => row.code === inactive)).toBe(false);
    expect((await mine(request("requests?status=APPROVED")).then(r => r.json())).data.requests).toHaveLength(0);
    expect((await mine(request("requests?page=0"))).status).toBe(422);
  });
  it("applies real manager hierarchy including indirect reports", async () => {
    await createId(); await createId(2); await createId(4); await createId(1);
    const data = (await (await approvals(request("approvals", 1))).json()).data;
    expect(data.scope).toBe("SUBORDINATES");
    expect(data.requests.map((row: { userId: string }) => row.userId).sort()).toEqual([ids[0], ids[4]].sort());
    expect((await approvals(request("approvals", 0))).status).toBe(403);
    expect((await mine(request("requests", 1)).then(r => r.json())).data.canApprove).toBe(true);
  });
  it("keeps approval summaries independent of tabs and lists departments without expanding the manager scope", async () => {
    await createId(); const approvedId = await createId(4); await createId(2);
    expect((await decision(approvedId)).status).toBe(200);
    for (const status of ["ALL", "PENDING", "APPROVED", "REJECTED"]) {
      const data = (await (await mine(request("requests?status=" + status, 1))).json()).data;
      expect(data.approvalCounts).toEqual({ total: 2, pending: 1, approved: 1, rejected: 0, withdrawn: 0, cancel_requested: 0, cancelled: 0 });
      expect(data.approvalPending).toBe(1);
      expect(data.departments.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining(departmentIds));
    }
    const outside = (await (await approvals(request("approvals?departmentId=" + departmentIds[1], 1))).json()).data;
    expect(outside.requests).toEqual([]);
    expect(outside.pagination.totalItems).toBe(0);
    const staff = (await (await mine(request("requests"))).json()).data;
    expect(staff.departments).toEqual([]); expect(staff.approvalCounts.total).toBe(0);
    await prisma.user.update({ where: { id: ids[2] }, data: { role: "MANAGER" } });
    try {
      const noReports = (await (await mine(request("requests", 2))).json()).data;
      expect(noReports.canApprove).toBe(true);
      expect(noReports.departments.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining(departmentIds));
      expect(noReports.approvalCounts.total).toBe(0);
      expect((await (await approvals(request("approvals?departmentId=" + departmentIds[0], 2))).json()).data.requests).toEqual([]);
    } finally { await prisma.user.update({ where: { id: ids[2] }, data: { role: "ACCOUNTANT" } }); }
  });
  it("records leave for a CEO without a supervisor and limits mobile decisions to the assigned reviewer", async () => {
    const automatic = await createId(3, { leaveType: "SICK" });
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: automatic } })).toMatchObject({ status: "APPROVED", approvalMode: "NO_VALIDATION", approverId: null });
    const own = (await prisma.leaveRequest.create({ data: { userId: ids[3], leaveType: "SICK", startDate: new Date(dates[2]), endDate: new Date(dates[2]), reason: "Legacy CEO request" } })).id;
    const assignedToManager = await createId(0, { leaveType: "SICK" });
    const assignedToCeo = await createId(2, { leaveType: "SICK" });
    expect((await decision(own, 3)).status).toBe(403);
    expect((await decision(assignedToManager, 3)).status).toBe(403);
    expect((await decision(assignedToCeo, 1)).status).toBe(403);
    const data = (await (await approvals(request("approvals", 3))).json()).data;
    expect(data.scope).toBe("ORGANIZATION"); expect(data.requests.every((row: { userId: string }) => row.userId !== ids[3])).toBe(true);
    expect((await decision(assignedToCeo, 3)).status).toBe(200);
  });
  it("requires a rejection reason and notifies the owner without deducting leave", async () => {
    const id = await createId();
    expect((await decision(id, 1, { status: "REJECTED", rejectReason: "a" })).status).toBe(422);
    expect((await decision(id, 1, { status: "REJECTED", rejectReason: "Synthetic rejection reason" })).status).toBe(200);
    const row = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
    expect(row.rejectReason).toBe("Synthetic rejection reason"); expect(row.approverId).toBe(ids[1]);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0);
    expect(await prisma.notification.count({ where: { userId: ids[0], entityId: id, link: "/hr/nghi-phep" } })).toBe(1);
  });
  it("uses current DB roles for HR organization-wide approval", async () => {
    await prisma.user.update({ where: { id: ids[5] }, data: { role: "HR" } });
    await prisma.userPermissionOverride.create({ data: { userId: ids[5], permission: "hr.leave.approve", effect: "ALLOW" } });
    const id = await createId(2);
    const response = await approvals(request("approvals", 5));
    expect(response.status).toBe(200);
    const data = (await response.json()).data;
    expect(data.scope).toBe("ORGANIZATION"); expect(data.requests.some((row: { id: string }) => row.id === id)).toBe(true);
    expect((await decision(id, 5)).status).toBe(200);
  });
  it("handles simultaneous decisions once, deducts once and audits once", async () => {
    const id = await createId();
    const responses = await Promise.all([decision(id), decision(id)]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "leave.request.approved" } })).toBe(1);
    expect(await prisma.notification.count({ where: { entityId: id, userId: ids[0] } })).toBe(1);
  });
  it("serializes concurrent submissions so one owner cannot create duplicate overlapping requests", async () => {
    const responses = await Promise.all([create(request("requests", 0, input())), create(request("requests", 0, input()))]);
    expect(responses.map(response => response.status).sort()).toEqual([201, 409]);
    expect(await prisma.leaveRequest.count({ where: { userId: ids[0] } })).toBe(1);
  });
  it("rechecks revoked permissions and inactive users instead of trusting token role", async () => {
    const id = await createId();
    await prisma.userPermissionOverride.update({ where: { userId_permission: { userId: ids[1], permission: "hr.leave.approve" } }, data: { effect: "DENY" } });
    expect((await decision(id)).status).toBe(403);
    await prisma.user.update({ where: { id: ids[0] }, data: { active: false } });
    expect((await mine(request("requests"))).status).toBe(401);
    const session = await signMobileTokens({ id: ids[5], email: `${ids[5]}@example.invalid`, role: "ACCOUNTANT" });
    await revokeMobileSession(session.refreshToken);
    const response = await mine(new Request("http://localhost/api/mobile/leave/requests", { headers: { authorization: "Bearer " + session.accessToken } }));
    expect(response.status).toBe(401);
  });

  const context = (id: string) => ({ params: Promise.resolve({ id }) });
  const draftInput = (overrides = {}) => ({ revision: 0, leaveType: type, startDate: dates[1], endDate: dates[1], period: "MORNING", reason: "Synthetic draft evidence", ...overrides });
  const putDraft = (id: string, user = 0, overrides = {}) => saveDraft(new Request(request("drafts", user, draftInput(overrides)), { method: "PUT" }), context(id));
  const uploadPdf = (id: string, revision: number, user = 0, name = "Giấy xác nhận.pdf", bytes = "%PDF-1.4 synthetic evidence") => {
    const form = new FormData(); form.append("revision", String(revision)); form.append("file", new File([bytes], name, { type: "application/pdf" }));
    return upload(new Request("http://localhost/api/mobile/leave/drafts/attachments", { method: "POST", headers: { authorization: "Bearer " + tokens[user].accessToken }, body: form }), context(id));
  };

  it("deducts exactly half a day, permits complementary sessions and rejects overlapping/full/multi-day half requests", async () => {
    const first = await createId(0, { period: "MORNING" });
    expect((await decision(first)).status).toBe(200);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0.5);
    expect((await create(request("requests", 0, input({ period: "MORNING" })))).status).toBe(409);
    expect((await create(request("requests", 0, input()))).status).toBe(409);
    const second = await createId(0, { period: "AFTERNOON" });
    expect((await decision(second)).status).toBe(200);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(1);
    expect((await create(request("requests", 0, input({ period: "MORNING", endDate: dates[2] })))).status).toBe(422);
  });

  it("previews working-day fractions, reserves half-day pending quota and ignores drafts for quota", async () => {
    const response = await preview(request(`preview?startDate=${dates[1]}&endDate=${dates[1]}&period=MORNING`));
    expect((await response.json()).data.totalDays).toBe(0.5);
    expect((await preview(request(`preview?startDate=${dates[0]}&endDate=${dates[0]}&period=MORNING`))).status).toBe(422);
    await prisma.leaveAnnualBalance.create({ data: { userId: ids[0], year: 2031, allocated: 12, openingUsed: 11.5 } });
    expect((await putDraft(prefix + "-quota")).status).toBe(200);
    await createId(0, { period: "MORNING" });
    expect((await create(request("requests", 0, input({ period: "AFTERNOON" })))).status).toBe(409);
    const data = (await (await mine(request("requests?year=2031"))).json()).data;
    expect(data.balance.pendingDays).toBe(0.5); expect(data.balance.remaining).toBe(0.5); expect(data.draftCount).toBe(1);
  });

  it("keeps partial drafts private and detects stale edits without changing approval counts", async () => {
    const id = prefix + "-draft";
    expect((await putDraft(id, 0, { leaveType: null, startDate: null, endDate: null, reason: "" })).status).toBe(200);
    expect((await readDraft(request("drafts", 2), context(id))).status).toBe(404);
    expect((await putDraft(id, 2)).status).toBe(404);
    expect((await putDraft(id)).status).toBe(409);
    expect((await putDraft(id, 0, { revision: 1 })).status).toBe(200);
    expect((await (await listDrafts(request("drafts"))).json()).data.drafts[0].reason).toBe("Synthetic draft evidence");
    expect((await (await mine(request("requests"))).json()).data.counts.total).toBe(0);
    expect((await deleteDraft(new Request(request("drafts", 2), { method: "DELETE" }), context(id))).status).toBe(404);
    expect((await deleteDraft(new Request(request("drafts"), { method: "DELETE" }), context(id))).status).toBe(200);
  });
  it("searches all saved drafts on the server and keeps other owners' matching drafts private", async () => {
    await putDraft(prefix + "-search-one", 0, { reason: "Family medical evidence" });
    await putDraft(prefix + "-search-two", 0, { reason: "Other personal business" });
    await putDraft(prefix + "-search-private", 2, { reason: "Family medical evidence" });
    const data = (await (await listDrafts(request("drafts?search=MEDICAL&limit=1"))).json()).data;
    expect(data.drafts).toHaveLength(1); expect(data.drafts[0].id).toBe(prefix + "-search-one");
    expect(data.pagination.totalItems).toBe(1); expect(data.pagination.hasMore).toBe(false);
    expect((await (await listDrafts(request("drafts?search=no-such-draft"))).json()).data.drafts).toEqual([]);
  });

  it("uploads Unicode evidence, checks contents and count, and removes files only from an owned draft", async () => {
    const id = prefix + "-files"; await putDraft(id);
    expect((await uploadPdf(id, 1, 2)).status).toBe(404);
    expect((await uploadPdf(id, 1, 0, "fake.pdf", "not a PDF")).status).toBe(422);
    expect((await uploadPdf(id, 1, 0, "script.html")).status).toBe(422);
    expect((await uploadPdf(id, 1, 0, "large.pdf", "%PDF-" + "a".repeat(10 * 1024 * 1024))).status).toBe(422);
    const uploaded = await uploadPdf(id, 1);
    expect(uploaded.status).toBe(201);
    let value = (await uploaded.json()).data;
    const file = value.attachments[0]; expect(file.originalName).toBe("Giấy xác nhận.pdf"); expect(file.storageKey).toBeUndefined();
    const downloaded = await download(request("attachments"), context(file.id));
    expect(Buffer.from((await downloaded.json()).data.base64, "base64").toString()).toBe("%PDF-1.4 synthetic evidence");
    expect((await download(request("attachments", 1), context(file.id))).status).toBe(403);
    for (let i = 1; i < 5; i++) value = (await (await uploadPdf(id, value.revision)).json()).data;
    expect((await uploadPdf(id, value.revision)).status).toBe(422);
    const response = await removeFile(new Request(request("attachments", 0, { revision: value.revision }), { method: "DELETE" }), context(file.id));
    expect(response.status).toBe(200);
    expect((await download(request("attachments"), context(file.id))).status).toBe(404);
  });

  it("submits a draft once under concurrent retries, attaches proof and enforces current reviewer scope", async () => {
    const id = prefix + "-submit"; await putDraft(id);
    const saved = (await (await uploadPdf(id, 1)).json()).data;
    const payload = input({ period: "MORNING", draftId: id, draftRevision: saved.revision });
    expect((await create(request("requests", 2, payload))).status).toBe(403);
    const responses = await Promise.all([create(request("requests", 0, payload)), create(request("requests", 0, payload))]);
    expect(responses.map(row => row.status)).toEqual([201, 201]);
    const requestId = (await responses[0].json()).data.id;
    expect((await responses[1].json()).data.id).toBe(requestId);
    expect(await prisma.leaveRequest.count({ where: { userId: ids[0] } })).toBe(1);
    expect((await (await listDrafts(request("drafts"))).json()).data.drafts).toHaveLength(0);
    expect((await putDraft(id, 0, { revision: saved.revision })).status).toBe(409);
    const file = saved.attachments[0];
    expect((await download(request("attachments", 1), context(file.id))).status).toBe(200);
    expect((await download(request("attachments", 2), context(file.id))).status).toBe(403);
    expect((await removeFile(new Request(request("attachments", 0, { revision: saved.revision }), { method: "DELETE" }), context(file.id))).status).toBe(404);
    expect((await deleteDraft(new Request(request("drafts"), { method: "DELETE" }), context(id))).status).toBe(404);
    await prisma.userPermissionOverride.update({ where: { userId_permission: { userId: ids[1], permission: "hr.leave.approve" } }, data: { effect: "DENY" } });
    expect((await download(request("attachments", 1), context(file.id))).status).toBe(403);
    expect((await decision(requestId, 3)).status).toBe(200);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0.5);
  });

  it("requires the latest draft revision before submission and filters approval results on the server", async () => {
    const id = prefix + "-revision"; await putDraft(id);
    expect((await create(request("requests", 0, input({ draftId: id, draftRevision: 99 })))).status).toBe(409);
    await createId(); await createId(4);
    const matches = (await (await approvals(request("approvals?search=Synthetic%20Leave%204", 1))).json()).data;
    expect(matches.requests).toHaveLength(1); expect(matches.requests[0].userId).toBe(ids[4]); expect(matches.pagination.totalItems).toBe(1);
    expect((await approvals(request("approvals?search=" + "x".repeat(101), 1))).status).toBe(422);
  });

  it("credits approved half days accurately in the monthly timesheet without doubling office attendance", async () => {
    await decision(await createId(0, { period: "MORNING" }));
    let sheet = (await buildMonthlyTimesheet("2031-05", ids[0])).data;
    expect(sheet.rows[0].days.find(day => day.date === dates[1])?.creditedDays).toBe(0.5);
    expect(sheet.rows[0].paidLeaveDays).toBe(0.5);
    await prisma.timekeepingLog.create({ data: { userId: ids[0], date: dates[1], checkInTime: new Date(dates[1] + "T06:00:00Z"), checkOutTime: new Date(dates[1] + "T10:00:00Z"), workHours: 4 } });
    sheet = (await buildMonthlyTimesheet("2031-05", ids[0])).data;
    expect(sheet.rows[0].presentDays).toBe(0.5); expect(sheet.rows[0].paidLeaveDays).toBe(0.5);
    expect(sheet.rows[0].days.find(day => day.date === dates[1])?.creditedDays).toBe(1);
    await decision(await createId(0, { period: "AFTERNOON" }));
    sheet = (await buildMonthlyTimesheet("2031-05", ids[0])).data;
    expect(sheet.rows[0].presentDays).toBe(0); expect(sheet.rows[0].paidLeaveDays).toBe(1);
  });

  const lifecycle = (id: string, action: string, user = 0, reason = "Synthetic lifecycle reason") => change(request("requests/change", user, { action, reason }), context(id));
  it("routes to a permitted supervisor and notifies them when submitting", async () => {
    const id = await createId();
    const row = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
    expect(row.assignedApproverId).toBe(ids[1]);
    expect(await prisma.notification.count({ where: { userId: ids[1], entityId: id, dedupeKey: `leave-submit:${id}:${ids[1]}` } })).toBe(1);
    const data = (await (await mine(request("requests"))).json()).data;
    expect(data.requests[0].assignedApproverName).toBe("Synthetic Leave 1");
  });
  it("routes to the department manager when a cross-department supervisor cannot approve", async () => {
    await prisma.user.update({ where: { id: ids[0] }, data: { supervisorId: ids[2] } });
    await prisma.department.update({ where: { id: departmentIds[0] }, data: { managerId: ids[1] } });
    try {
      const id = await createId();
      expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).assignedApproverId).toBe(ids[1]);
      const queue = await approvals(request("approvals?status=PENDING", 1));
      expect((await queue.json()).data.requests.some((row: { id: string }) => row.id === id)).toBe(true);
      expect((await decision(id)).status).toBe(200);
    } finally {
      await prisma.user.update({ where: { id: ids[0] }, data: { supervisorId: ids[1] } });
      await prisma.department.update({ where: { id: departmentIds[0] }, data: { managerId: null } });
    }
  });
  it("honors an explicit cross-department reviewer and never grants approval to the employee", async () => {
    await prisma.userPermissionOverride.create({ data: { userId: ids[5], permission: "hr.leave.approve", effect: "ALLOW" } });
    await prisma.user.update({ where: { id: ids[0] }, data: { leaveApproverId: ids[5] } });
    try {
      const id = await createId();
      expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).assignedApproverId).toBe(ids[5]);
      expect((await decision(id, 1)).status).toBe(403);
      expect((await decision(id, 0)).status).toBe(403);
      const queue = await approvals(request("approvals?status=PENDING", 5));
      expect((await queue.json()).data.requests.some((row: { id: string }) => row.id === id)).toBe(true);
      await prisma.userPermissionOverride.update({ where: { userId_permission: { userId: ids[5], permission: "hr.leave.approve" } }, data: { effect: "DENY" } });
      expect((await decision(id, 5)).status).toBe(403);
      await prisma.userPermissionOverride.update({ where: { userId_permission: { userId: ids[5], permission: "hr.leave.approve" } }, data: { effect: "ALLOW" } });
      expect((await decision(id, 5)).status).toBe(200);
    } finally {
      await prisma.user.update({ where: { id: ids[0] }, data: { leaveApproverId: null } });
      await prisma.userPermissionOverride.delete({ where: { userId_permission: { userId: ids[5], permission: "hr.leave.approve" } } });
    }
  });
  it("withdraws only the owner's pending request, releases its reservation and permits resubmission", async () => {
    const id = await createId();
    expect((await lifecycle(id, "WITHDRAW", 2)).status).toBe(403);
    expect((await lifecycle(id, "WITHDRAW", 0, "a")).status).toBe(422);
    expect((await lifecycle(id, "WITHDRAW")).status).toBe(200);
    expect((await getAnnualBalances(ids[0], 2031)).balance.pendingDays).toBe(0);
    expect((await decision(id)).status).toBe(409);
    expect((await lifecycle(id, "WITHDRAW")).status).toBe(409);
    expect(await createId()).not.toBe(id);
    const data = (await (await mine(request("requests?status=WITHDRAWN"))).json()).data;
    expect(data.requests).toHaveLength(1); expect(data.counts.withdrawn).toBe(1);
  });
  it("keeps approved credit and quota until cancellation is approved, including rejected and concurrent cancellation decisions", async () => {
    const id = await createId(0, { period: "MORNING" }); await decision(id);
    expect((await lifecycle(id, "REQUEST_CANCEL")).status).toBe(200);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0.5);
    expect((await buildMonthlyTimesheet("2031-05", ids[0])).data.rows[0].paidLeaveDays).toBe(0.5);
    expect((await create(request("requests", 0, input({ period: "MORNING" })))).status).toBe(409);
    expect((await lifecycle(id, "APPROVE_CANCEL", 0)).status).toBe(403);
    expect((await lifecycle(id, "APPROVE_CANCEL", 2)).status).toBe(403);
    expect((await lifecycle(id, "REJECT_CANCEL", 1)).status).toBe(200);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).status).toBe("APPROVED");
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0.5);
    expect((await lifecycle(id, "REQUEST_CANCEL")).status).toBe(200);
    const results = await Promise.all([lifecycle(id, "APPROVE_CANCEL", 1), lifecycle(id, "APPROVE_CANCEL", 1)]);
    expect(results.map(item => item.status).sort()).toEqual([200, 409]);
    const row = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("CANCELLED"); expect(row.approverId).toBe(ids[1]); expect(row.cancelledById).toBe(ids[1]);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0);
    expect((await buildMonthlyTimesheet("2031-05", ids[0])).data.rows[0].paidLeaveDays).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "leave.request.approve_cancel" } })).toBe(1);
  });
  it("freezes policy and yearly debits so edits to the type cannot rewrite an existing request", async () => {
    const id = await createId(0, { period: "MORNING" });
    await prisma.leaveTypeSetting.update({ where: { code: type }, data: { label: "Changed policy", deductAnnualLeave: false, workCredit: 0, isActive: false } });
    try {
      expect((await decision(id)).status).toBe(200);
      const data = (await (await mine(request("requests"))).json()).data;
      expect(data.requests[0].leaveTypeLabel).toBe("Synthetic annual leave");
      expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0.5);
      expect((await buildMonthlyTimesheet("2031-05", ids[0])).data.rows[0].paidLeaveDays).toBe(0.5);
      expect((await lifecycle(id, "REQUEST_CANCEL")).status).toBe(200);
      expect((await lifecycle(id, "APPROVE_CANCEL", 1)).status).toBe(200);
      expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0);
    } finally { await prisma.leaveTypeSetting.update({ where: { code: type }, data: { label: "Synthetic annual leave", deductAnnualLeave: true, workCredit: 1, isActive: true } }); }
  });
  it("splits cross-year requests and returns cancellation quota to the original years", async () => {
    const id = await createId(0, { startDate: "2031-12-31", endDate: "2032-01-01" });
    const charges = await prisma.leaveYearCharge.findMany({ where: { requestId: id }, orderBy: { year: "asc" } });
    expect(charges.map(({ year, days }) => ({ year, days }))).toEqual([{ year: 2031, days: 1 }, { year: 2032, days: 1 }]);
    await decision(id);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(1);
    expect((await getAnnualBalances(ids[0], 2032)).balance.leaveUsed).toBe(1);
    await lifecycle(id, "REQUEST_CANCEL"); await lifecycle(id, "APPROVE_CANCEL", 1);
    expect((await getAnnualBalances(ids[0], 2031)).balance.leaveUsed).toBe(0);
    expect((await getAnnualBalances(ids[0], 2032)).balance.leaveUsed).toBe(0);
  });
  it("rechecks a reduced annual allocation before approval and still allows rejecting the request", async () => {
    const id = await createId();
    await prisma.leaveAnnualBalance.update({ where: { userId_year: { userId: ids[0], year: 2031 } }, data: { allocated: 0 } });
    expect((await decision(id)).status).toBe(409);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING");
    expect((await decision(id, 1, { status: "REJECTED", rejectReason: "Allocation no longer valid" })).status).toBe(200);
  });
  it("reconciles morning and afternoon attendance flags after approval and cancellation", async () => {
    const settingId = prefix + "-half-day-shift";
    await prisma.timekeepingSetting.create({ data: { id: settingId, effectiveDate: new Date("2030-01-01"), workingDays: ["T2", "T3", "T4", "T5", "T6"], standardCheckIn: "08:00", lateThreshold: "08:15", standardCheckOut: "17:00", lunchBreakStart: "12:00", lunchBreakEnd: "13:00" } });
    try {
      const id = await createId(0, { period: "MORNING" });
      await prisma.timekeepingLog.create({ data: { userId: ids[0], date: dates[1], checkInTime: new Date(dates[1] + "T06:05:00Z"), checkOutTime: new Date(dates[1] + "T10:00:00Z"), isLate: true, status: "LATE" } });
      await decision(id);
      expect((await prisma.timekeepingLog.findUniqueOrThrow({ where: { userId_date: { userId: ids[0], date: dates[1] } } })).isLate).toBe(false);
      await lifecycle(id, "REQUEST_CANCEL"); await lifecycle(id, "APPROVE_CANCEL", 1);
      expect((await prisma.timekeepingLog.findUniqueOrThrow({ where: { userId_date: { userId: ids[0], date: dates[1] } } })).isLate).toBe(true);
      const afternoon = await createId(0, { startDate: dates[2], endDate: dates[2], period: "AFTERNOON" });
      await prisma.timekeepingLog.create({ data: { userId: ids[0], date: dates[2], checkInTime: new Date(dates[2] + "T01:00:00Z"), checkOutTime: new Date(dates[2] + "T05:00:00Z"), isEarlyLeave: true } });
      await decision(afternoon);
      expect((await prisma.timekeepingLog.findUniqueOrThrow({ where: { userId_date: { userId: ids[0], date: dates[2] } } })).isEarlyLeave).toBe(false);
    } finally { await prisma.timekeepingSetting.delete({ where: { id: settingId } }); }
  });
  it("falls back from a supervisor without permission and blocks submissions with no independent reviewer", async () => {
    await prisma.user.update({ where: { id: ids[0] }, data: { supervisorId: ids[2] } });
    try {
      const id = await createId();
      expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).assignedApproverId).toBe(ids[3]);
      await prisma.user.updateMany({ where: { id: { in: [ids[1], ids[3], ids[5]] } }, data: { active: false } });
      expect((await create(request("requests", 0, input({ startDate: dates[2], endDate: dates[2] })))).status).toBe(422);
    } finally {
      await prisma.user.update({ where: { id: ids[0] }, data: { supervisorId: ids[1] } });
      await prisma.user.updateMany({ where: { id: { in: [ids[1], ids[3], ids[5]] } }, data: { active: true } });
    }
  });
  it("preserves unmatched legacy used leave once without double counting requests assigned to different years", async () => {
    const year = (await getAnnualBalances(ids[0])).balance.year;
    await prisma.leaveAnnualBalance.deleteMany({ where: { userId: ids[0] } });
    await prisma.employeeProfile.update({ where: { userId: ids[0] }, data: { leaveUsed: 2.5 } });
    await prisma.leaveRequest.createMany({ data: [
      { userId: ids[0], leaveType: "ANNUAL", startDate: new Date(`${year}-06-09`), endDate: new Date(`${year}-06-09`), daysCount: 1, reason: "Synthetic historical current-year leave", status: "APPROVED" },
      { userId: ids[0], leaveType: "ANNUAL", startDate: new Date(`${year + 1}-06-09`), endDate: new Date(`${year + 1}-06-09`), daysCount: 0.5, period: "MORNING", reason: "Synthetic historical future-year leave", status: "APPROVED" },
    ] });
    const current = (await getAnnualBalances(ids[0], year)).balance;
    expect(current.openingUsed).toBe(1); expect(current.leaveUsed).toBe(2);
    expect((await getAnnualBalances(ids[0], year + 1)).balance.leaveUsed).toBe(0.5);
    expect(await prisma.auditLog.count({ where: { userId: ids[0], action: "leave.history.snapshot_backfill" } })).toBe(1);
  });
  it("ignores a previously saved submission policy during mobile request lifecycle", async () => {
    const key = "hr.leave.submission-policy", prior = await prisma.systemSetting.findUnique({ where: { key } });
    const policy = { allowPastRequests: false, minNoticeDays: 365, maxRetroactiveDays: 0, lockedThrough: dates[2] };
    try {
      await prisma.systemSetting.upsert({ where: { key }, create: { key, value: JSON.stringify(policy) }, update: { value: JSON.stringify(policy) } });
      const id = await createId();
      expect((await decision(id)).status).toBe(200);
      expect((await lifecycle(id, "REQUEST_CANCEL")).status).toBe(200);
      expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).status).toBe("CANCEL_REQUESTED");
    } finally {
      if (prior) await prisma.systemSetting.update({ where: { key }, data: { value: prior.value } }); else await prisma.systemSetting.deleteMany({ where: { key } });
    }
  });
});
