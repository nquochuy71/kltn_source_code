import { randomUUID, createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// These tests use PostgreSQL, never an in-memory session mock. The guard below
// prevents running fixture cleanup against an application/customer database.
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});

import { prisma } from "@/lib/db";
import { getMobileAuthUser, refreshMobileSession, revokeMobileSession, signMobileTokens, verifyMobileToken } from "../mobile-auth";
import { POST as login } from "@/app/api/mobile/auth/login/route";
import { POST as refresh } from "@/app/api/mobile/auth/refresh/route";
import { POST as logout } from "@/app/api/mobile/auth/logout/route";

const testUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const fixtureIds: string[] = [];
let user: { id: string; email: string; role: "ACCOUNTANT" };
const password = randomUUID();
const request = (path: string, body: unknown) => new NextRequest("http://localhost/api/mobile/" + path, { method: "POST", body: JSON.stringify(body) });
const bearer = (token: string) => new Request("http://localhost/api/mobile/me", { headers: { authorization: "Bearer " + token } });

describe.skipIf(!testUrl)("mobile auth with real PostgreSQL sessions", () => {
  beforeAll(() => {
    if (!testUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(testUrl).pathname)) throw new Error("Use a dedicated kltn_mb_auth_* test database");
    vi.stubEnv("MOBILE_JWT_SECRET", "mobile-auth-integration-test-secret-" + randomUUID());
  });
  beforeEach(async () => {
    const created = await prisma.user.create({ data: { email: "auth-test-" + randomUUID() + "@example.invalid", name: "Mobile Auth Test", passwordHash: await bcrypt.hash(password, 4), role: "ACCOUNTANT" } });
    user = { id: created.id, email: created.email, role: "ACCOUNTANT" };
    fixtureIds.push(user.id);
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: fixtureIds } } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("stores only the refresh hash and gives each login its own session", async () => {
    const first = await signMobileTokens(user);
    const second = await signMobileTokens(user);
    const firstClaims = await verifyMobileToken(first.refreshToken);
    const secondClaims = await verifyMobileToken(second.refreshToken);
    expect(firstClaims?.sid).not.toBe(secondClaims?.sid);
    const session = await prisma.mobileSession.findUniqueOrThrow({ where: { id: firstClaims!.sid } });
    expect(session.refreshTokenHash).toBe(createHash("sha256").update(first.refreshToken).digest("hex"));
    expect(session.refreshTokenHash).not.toBe(first.refreshToken);
    expect(firstClaims!.exp - firstClaims!.iat).toBe(2592000);
  });

  it("revokes access and refresh immediately while preserving the other device", async () => {
    const first = await signMobileTokens(user);
    const other = await signMobileTokens(user);
    expect((await getMobileAuthUser(bearer(first.accessToken)))?.id).toBe(user.id);
    expect(await revokeMobileSession(first.refreshToken)).toBe(true);
    expect(await getMobileAuthUser(bearer(first.accessToken))).toBeNull();
    expect((await refreshMobileSession(first.refreshToken)).error).toBe("INVALID_REFRESH_TOKEN");
    expect((await getMobileAuthUser(bearer(other.accessToken)))?.id).toBe(user.id);
    expect((await refreshMobileSession(other.refreshToken)).tokens).toBeDefined();
    expect(await revokeMobileSession(first.refreshToken)).toBe(true);
  });

  it("accepts concurrent refreshes without extending the session lifetime", async () => {
    const tokens = await signMobileTokens(user);
    const results = await Promise.all([refreshMobileSession(tokens.refreshToken), refreshMobileSession(tokens.refreshToken)]);
    for (const result of results) {
      expect(result.tokens?.refreshToken).toBe(tokens.refreshToken);
      expect((await verifyMobileToken(result.tokens!.accessToken))?.sid).toBe((await verifyMobileToken(tokens.accessToken))?.sid);
    }
    expect(results[0].tokens?.accessToken).not.toBe(results[1].tokens?.accessToken);
  });

  it("checks current account status and role from the database", async () => {
    const tokens = await signMobileTokens(user);
    await prisma.user.update({ where: { id: user.id }, data: { role: "SALES" } });
    const renewed = await refreshMobileSession(tokens.refreshToken);
    expect((await verifyMobileToken(renewed.tokens!.accessToken))?.role).toBe("SALES");
    await prisma.user.update({ where: { id: user.id }, data: { active: false } });
    expect(await getMobileAuthUser(bearer(tokens.accessToken))).toBeNull();
    expect((await refreshMobileSession(tokens.refreshToken)).error).toBe("ACCOUNT_DISABLED");
  });

  it("rejects an expired session even if the JWT is still within its lifetime", async () => {
    const tokens = await signMobileTokens(user);
    const payload = await verifyMobileToken(tokens.refreshToken);
    await prisma.mobileSession.update({ where: { id: payload!.sid }, data: { expiresAt: new Date(0) } });
    expect(await getMobileAuthUser(bearer(tokens.accessToken))).toBeNull();
    expect((await refreshMobileSession(tokens.refreshToken)).error).toBe("INVALID_REFRESH_TOKEN");
  });

  it("rejects altered signatures and access/refresh type confusion", async () => {
    const tokens = await signMobileTokens(user);
    expect(await verifyMobileToken(tokens.accessToken.slice(0, -15) + "invalid-signature")).toBeNull();
    expect(await getMobileAuthUser(bearer(tokens.refreshToken))).toBeNull();
    expect((await refreshMobileSession(tokens.accessToken)).error).toBe("INVALID_REFRESH_TOKEN");
    expect(await revokeMobileSession(tokens.accessToken)).toBe(false);
  });

  it("rejects a refresh credential whose hash no longer matches its session", async () => {
    const tokens = await signMobileTokens(user);
    const payload = await verifyMobileToken(tokens.refreshToken);
    await prisma.mobileSession.update({ where: { id: payload!.sid }, data: { refreshTokenHash: "replaced" } });
    expect((await refreshMobileSession(tokens.refreshToken)).error).toBe("INVALID_REFRESH_TOKEN");
  });

  it("normalizes email and runs login -> refresh -> logout with the real route handlers", async () => {
    const res = await login(request("auth/login", { email: " " + user.email.toUpperCase() + " ", password }));
    expect(res.status).toBe(200);
    const body = await res.json();
    const tokens = body.data.tokens;
    expect(body.data.user.passwordHash).toBeUndefined();
    expect((await refresh(request("auth/refresh", { refreshToken: tokens.refreshToken }))).status).toBe(200);
    expect((await logout(request("auth/logout", { refreshToken: tokens.refreshToken }))).status).toBe(200);
    expect((await refresh(request("auth/refresh", { refreshToken: tokens.refreshToken }))).status).toBe(401);
  });

  it.each([login, refresh, logout])("returns 400 for malformed JSON", async handler => {
    const response = await handler(new NextRequest("http://localhost/api/mobile/auth/test", { method: "POST", body: "{invalid-json" }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_INPUT");
  });

  it("rejects missing logout credentials and wrong passwords", async () => {
    expect((await logout(request("auth/logout", {}))).status).toBe(400);
    expect((await login(request("auth/login", { email: user.email, password: "incorrect" }))).status).toBe(401);
  });

  it("fails closed when no JWT secret is configured", async () => {
    const previous = process.env.MOBILE_JWT_SECRET;
    for (const key of ["MOBILE_JWT_SECRET", "AUTH_SECRET", "NEXTAUTH_SECRET", "JWT_SECRET"]) vi.stubEnv(key, "");
    await expect(signMobileTokens(user)).rejects.toThrow("secret");
    vi.unstubAllEnvs();
    vi.stubEnv("MOBILE_JWT_SECRET", previous);
  });
});
