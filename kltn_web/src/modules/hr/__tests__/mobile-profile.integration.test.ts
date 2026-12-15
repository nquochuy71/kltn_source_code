import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});

import { prisma } from "@/lib/db";
import { deleteFile } from "@/lib/storage";
import { signMobileTokens, revokeMobileSession, getMobileAuthUser, refreshMobileSession, verifyMobileToken, StaleMobileCredentialsError } from "@/lib/mobile-auth";
import { changePersonalPassword } from "../profile-service";
import { GET as getProfile, PATCH as updateProfile, OPTIONS } from "@/app/api/mobile/me/profile/route";
import { POST as changePassword } from "@/app/api/mobile/me/password/route";
import { GET as getAvatar, POST as uploadAvatar } from "@/app/api/mobile/me/avatar/route";
import { POST as login } from "@/app/api/mobile/auth/login/route";

const testUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const ids = ["mb-profile-a-" + randomUUID(), "mb-profile-b-" + randomUUID()];
const password = "ProfileTest-" + randomUUID();
const contact = { phone: "0901234567", birthday: "2000-05-10", address: "Địa chỉ thử nghiệm" };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jr1kAAAAASUVORK5CYII=", "base64");
const storedKeys: string[] = [];
let tokens: Awaited<ReturnType<typeof signMobileTokens>>;
let originalHash: string;

function request(path: string, options: { method?: string; body?: unknown; raw?: string | FormData; token?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { authorization: "Bearer " + (options.token ?? tokens.accessToken), ...options.headers };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return new Request("http://localhost/api/mobile/me/" + path, {
    method: options.method ?? (options.body !== undefined || options.raw !== undefined ? "POST" : "GET"),
    headers, body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
}

describe.skipIf(!testUrl)("mobile personal profile with real PostgreSQL and local file storage", () => {
  beforeAll(async () => {
    if (!testUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(testUrl).pathname)) throw new Error("Use a dedicated kltn_mb_auth_* test database");
    if (process.env.STORAGE_DRIVER !== "local" || !process.env.STORAGE_LOCAL_DIR?.includes("kltn-mobile-profile-20261021")) throw new Error("Use isolated profile test storage");
    vi.stubEnv("MOBILE_JWT_SECRET", "profile-integration-secret-" + randomUUID());
    originalHash = await bcrypt.hash(password, 4);
    await prisma.user.createMany({ data: ids.map((id, index) => ({ id, email: `${id}@example.invalid`, name: `Mobile Profile Test ${index}`, role: "ACCOUNTANT", passwordHash: originalHash })) });
  });
  beforeEach(async () => {
    await prisma.user.update({ where: { id: ids[0] }, data: { active: true, deletedAt: null, passwordHash: originalHash } });
    await prisma.leaveAllocation.deleteMany({ where: { userId: { in: ids } } });
    for (const id of ids) {
      await prisma.employeeProfile.upsert({ where: { userId: id }, create: { userId: id, code: id, annualLeave: 12, leaveUsed: 2 }, update: { phone: null, address: null, birthday: null, avatarKey: null } });
      const year = new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" }).format(new Date());
      await prisma.leaveAllocation.create({ data: {
        userId: id, createdById: id, leaveTypeCode: "ANNUAL", name: "Synthetic profile allowance", status: "APPROVED",
        days: 12, startDate: `${year}-01-01`, endDate: `${year}-12-31`, legacyOpeningUsed: 2,
        credits: { create: { key: "regular", days: 12, effectiveDate: `${year}-01-01`, expiresAt: `${year}-12-31` } },
      } });
    }
    tokens = await signMobileTokens({ id: ids[0], email: `${ids[0]}@example.invalid`, role: "ACCOUNTANT" });
  });
  afterAll(async () => {
    for (const key of storedKeys) await deleteFile(key);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.leaveAllocation.deleteMany({ where: { userId: { in: ids } } });
    await prisma.employeeProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("requires an active Bearer session on every profile operation", async () => {
    for (const handler of [getProfile, updateProfile, getAvatar, uploadAvatar, changePassword]) {
      const response = await handler(request("profile", { token: "invalid" }));
      expect(response.status).toBe(401);
    }
    expect((await OPTIONS()).status).toBe(204);
  });

  it("returns only the session owner's profile and no HR secrets", async () => {
    const response = await getProfile(request("profile?userId=" + ids[1]));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(body.data.id).toBe(ids[0]);
    expect(body.data.annualLeave).toBe(12);
    expect(body.data.leaveUsed).toBe(2);
    expect(body.data).toHaveProperty("positionName");
    for (const key of ["passwordHash", "avatarKey", "baseSalary", "salary", "identityNumber", "jobTitleName"]) expect(body.data).not.toHaveProperty(key);
  });

  it("updates and audits editable fields without accepting a different owner or HR fields", async () => {
    const response = await updateProfile(request("profile", { method: "PATCH", body: { ...contact, phone: " 0901234567 ", userId: ids[1], role: "CEO", code: "FORGED", annualLeave: 1000 } }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.phone).toBe(contact.phone);
    expect(body.data.birthday).toBe(contact.birthday);
    const [own, other, user, audit] = await Promise.all([
      prisma.employeeProfile.findUniqueOrThrow({ where: { userId: ids[0] } }),
      prisma.employeeProfile.findUniqueOrThrow({ where: { userId: ids[1] } }),
      prisma.user.findUniqueOrThrow({ where: { id: ids[0] } }),
      prisma.auditLog.findFirst({ where: { userId: ids[0], action: "employee.profile.self_update" } }),
    ]);
    expect(own.code).toBe(ids[0]); expect(own.annualLeave).toBe(12);
    expect(own.birthday?.toISOString()).toBe("2000-05-10T00:00:00.000Z");
    expect(other.phone).toBeNull(); expect(user.role).toBe("ACCOUNTANT"); expect(audit).not.toBeNull();
  });

  it.each([
    { phone: "invalid" }, { birthday: "2000-02-30" }, { birthday: "2999-01-01" }, { address: "a".repeat(501) }, { phone: null },
  ])("rejects invalid contact data before writing: %j", async invalid => {
    expect((await updateProfile(request("profile", { method: "PATCH", body: { ...contact, ...invalid } }))).status).toBe(400);
    expect((await prisma.employeeProfile.findUniqueOrThrow({ where: { userId: ids[0] } })).phone).toBeNull();
  });

  it("clears optional fields explicitly", async () => {
    await updateProfile(request("profile", { method: "PATCH", body: contact }));
    expect((await updateProfile(request("profile", { method: "PATCH", body: { phone: "", birthday: "", address: "" } }))).status).toBe(200);
    const saved = await prisma.employeeProfile.findUniqueOrThrow({ where: { userId: ids[0] } });
    expect(saved.phone).toBeNull(); expect(saved.address).toBeNull(); expect(saved.birthday).toBeNull();
  });

  it("returns 400 for malformed JSON and multipart bodies", async () => {
    expect((await updateProfile(request("profile", { method: "PATCH", raw: "{broken" }))).status).toBe(400);
    expect((await changePassword(request("password", { raw: "{broken" }))).status).toBe(400);
    expect((await uploadAvatar(request("avatar", { raw: "not multipart" }))).status).toBe(400);
  });

  it.each([
    { currentPassword: "wrong-password", newPassword: "NewPassword123", confirmPassword: "NewPassword123" },
    { currentPassword: password, newPassword: "short", confirmPassword: "short" },
    { currentPassword: password, newPassword: "NewPassword123", confirmPassword: "Mismatch123" },
    { currentPassword: password, newPassword: password, confirmPassword: password },
  ])("rejects an invalid password change %#", async body => {
    expect((await changePassword(request("password", { body }))).status).toBe(400);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids[0] } })).passwordHash).toBe(originalHash);
  });

  it("changes the real login password, preserves the other user and records an audit", async () => {
    const next = "NewProfilePassword-" + randomUUID();
    expect((await changePassword(request("password", { body: { currentPassword: password, newPassword: next, confirmPassword: next } }))).status).toBe(200);
    const doLogin = (candidate: string) => login(new NextRequest("http://localhost/api/mobile/auth/login", { method: "POST", body: JSON.stringify({ email: `${ids[0]}@example.invalid`, password: candidate }) }));
    expect((await doLogin(password)).status).toBe(401);
    expect((await doLogin(next)).status).toBe(200);
    expect(await bcrypt.compare(password, (await prisma.user.findUniqueOrThrow({ where: { id: ids[1] } })).passwordHash)).toBe(true);
    expect(await prisma.auditLog.count({ where: { userId: ids[0], action: "user.password.self_change" } })).toBeGreaterThan(0);
  });

  it("revokes other devices after a mobile password change and ignores a forged session ID", async () => {
    const other = await signMobileTokens({ id: ids[0], email: `${ids[0]}@example.invalid`, role: "ACCOUNTANT" });
    const unrelated = await signMobileTokens({ id: ids[1], email: `${ids[1]}@example.invalid`, role: "ACCOUNTANT" });
    const forgedSessionId = (await verifyMobileToken(other.accessToken))!.sid;
    const next = "NewProfilePassword-" + randomUUID();
    expect((await changePassword(request("password", { body: { currentPassword: password, newPassword: next, confirmPassword: next, sessionId: forgedSessionId } }))).status).toBe(200);
    expect(await getMobileAuthUser(request("profile", { token: other.accessToken }))).toBeNull();
    expect((await refreshMobileSession(other.refreshToken)).error).toBe("INVALID_REFRESH_TOKEN");
    expect((await getMobileAuthUser(request("profile")))?.id).toBe(ids[0]);
    expect((await refreshMobileSession(tokens.refreshToken)).tokens).toBeDefined();
    expect((await getMobileAuthUser(request("profile", { token: unrelated.accessToken })))?.id).toBe(ids[1]);
  });

  it("revokes every mobile session when changing the password from web and rejects a stale login", async () => {
    const staleHash = (await prisma.user.findUniqueOrThrow({ where: { id: ids[0] } })).passwordHash;
    const next = "NewWebPassword-" + randomUUID();
    await changePersonalPassword(ids[0], { currentPassword: password, newPassword: next, confirmPassword: next });
    expect(await getMobileAuthUser(request("profile"))).toBeNull();
    expect((await refreshMobileSession(tokens.refreshToken)).error).toBe("INVALID_REFRESH_TOKEN");
    await expect(signMobileTokens({ id: ids[0], email: `${ids[0]}@example.invalid`, role: "ACCOUNTANT" }, staleHash)).rejects.toBeInstanceOf(StaleMobileCredentialsError);
    const fresh = await signMobileTokens({ id: ids[0], email: `${ids[0]}@example.invalid`, role: "ACCOUNTANT" }, (await prisma.user.findUniqueOrThrow({ where: { id: ids[0] } })).passwordHash);
    expect((await getMobileAuthUser(request("profile", { token: fresh.accessToken })))?.id).toBe(ids[0]);
  });

  it("uploads a real PNG, reads it through the authenticated API and audits the owner", async () => {
    const form = new FormData(); form.set("avatar", new File([png], "avatar.png", { type: "image/png" }));
    const response = await uploadAvatar(request("avatar", { raw: form }));
    expect(response.status).toBe(200);
    expect((await response.json()).data.avatarUrl).toMatch(/^\/api\/mobile\/me\/avatar\?v=/);
    const stored = await prisma.employeeProfile.findUniqueOrThrow({ where: { userId: ids[0] } });
    storedKeys.push(stored.avatarKey!);
    expect(stored.avatarKey).toContain(`avatars/${ids[0]}/`);
    expect((await (await getAvatar(request("avatar"))).json()).data.dataUrl).toBe(`data:image/png;base64,${png.toString("base64")}`);
    expect((await prisma.employeeProfile.findUniqueOrThrow({ where: { userId: ids[1] } })).avatarKey).toBeNull();
    expect(await prisma.auditLog.count({ where: { userId: ids[0], action: "employee.avatar.self_update" } })).toBeGreaterThan(0);
  });

  it("rejects image spoofing, oversized uploads and absent avatars", async () => {
    expect((await getAvatar(request("avatar"))).status).toBe(404);
    const invalid = new FormData(); invalid.set("avatar", new File(["fake-image"], "avatar.png", { type: "image/png" }));
    expect((await uploadAvatar(request("avatar", { raw: invalid }))).status).toBe(400);
    const oversized = new FormData(); oversized.set("avatar", new File([new Uint8Array(2 * 1024 * 1024 + 1)], "avatar.png", { type: "image/png" }));
    expect((await uploadAvatar(request("avatar", { raw: oversized }))).status).toBe(400);
    expect((await uploadAvatar(request("avatar", { raw: invalid, headers: { "content-length": String(3 * 1024 * 1024) } }))).status).toBe(413);
  });

  it("does not invent an employee code or leave allowance when no HR profile exists", async () => {
    await prisma.employeeProfile.delete({ where: { userId: ids[0] } });
    const data = (await (await getProfile(request("profile"))).json()).data;
    expect(data.code).toBe("Chưa thiết lập"); expect(data.annualLeave).toBe(0); expect(data.avatarUrl).toBeNull();
  });

  it("rejects disabled and revoked sessions immediately", async () => {
    await prisma.user.update({ where: { id: ids[0] }, data: { active: false } });
    expect((await getProfile(request("profile"))).status).toBe(401);
    await prisma.user.update({ where: { id: ids[0] }, data: { active: true } });
    await revokeMobileSession(tokens.refreshToken);
    expect((await getProfile(request("profile"))).status).toBe(401);
  });
  it("uses approved allocations instead of the retired annual-balance carry mechanism", async () => {
    const initial = (await (await getProfile(request("profile"))).json()).data;
    const year = initial.leaveYear as number;
    expect(year).toBeGreaterThan(2020);
    await prisma.leaveAnnualBalance.upsert({ where: { userId_year: { userId: ids[0], year: year + 1 } },
      create: { userId: ids[0], year: year + 1, allocated: 12, carried: 3 }, update: { carried: 3 } });
    const data = (await (await getProfile(request("profile"))).json()).data;
    expect(data.leaveUsed).toBe(initial.leaveUsed);
    expect(data.leaveRemaining).toBe(initial.leaveRemaining);
    expect(data.annualLeave).toBe(initial.annualLeave);
  });
});
