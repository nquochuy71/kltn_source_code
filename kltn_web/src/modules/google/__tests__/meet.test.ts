/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    googleOAuthConnection: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("@/modules/google/settings", () => ({
  getGoogleOAuthCredentials: vi.fn().mockResolvedValue({
    clientId: "client-id",
    clientSecret: "client-secret",
    workspaceDomain: "",
  }),
}));

import { prisma } from "@/lib/db";
import { encryptGoogleSecret } from "../crypto";
import { createGoogleMeetSpace } from "../meet";
import { GOOGLE_MEET_CREATE_SCOPE } from "../scopes";

const db = prisma as any;
const TEST_KEY = Buffer.alloc(32, 9).toString("base64");

describe("Google Meet service", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GOOGLE_OAUTH_ENCRYPTION_KEY = TEST_KEY;
  });

  it("làm mới access token đã hết hạn rồi tạo phòng Meet", async () => {
    db.googleOAuthConnection.findUnique.mockResolvedValue({
      accessTokenEncrypted: encryptGoogleSecret("old-access", TEST_KEY),
      refreshTokenEncrypted: encryptGoogleSecret("refresh-token", TEST_KEY),
      accessTokenExpiresAt: new Date(Date.now() - 60_000),
      scope: GOOGLE_MEET_CREATE_SCOPE,
    });
    db.googleOAuthConnection.update.mockResolvedValue({ id: "connection-1" });

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        access_token: "new-access",
        expires_in: 3600,
        token_type: "Bearer",
      }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        name: "spaces/abc",
        meetingUri: "https://meet.google.com/abc-defg-hij",
        meetingCode: "abc-defg-hij",
      }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createGoogleMeetSpace("user-a")).resolves.toMatchObject({
      name: "spaces/abc",
      meetingUri: "https://meet.google.com/abc-defg-hij",
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://meet.googleapis.com/v2/spaces",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer new-access" }),
      }),
    );
    expect(db.googleOAuthConnection.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-a" } }),
    );
  });

  it.each([null, "openid email profile", GOOGLE_MEET_CREATE_SCOPE + ".extra"])("yêu cầu cấp quyền lại khi scope không hợp lệ: %s", async scope => {
    db.googleOAuthConnection.findUnique.mockResolvedValue({ scope, accessTokenExpiresAt: new Date(Date.now() + 3600000) });
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(createGoogleMeetSpace("user-a")).rejects.toMatchObject({ code: "GOOGLE_OAUTH_RECONNECT_REQUIRED", httpStatus: 409 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }, "GOOGLE_OAUTH_RECONNECT_REQUIRED", 409],
    [{ reason: "SERVICE_DISABLED" }, "GOOGLE_MEET_CREATE_FAILED", 502],
  ])("phân biệt lỗi thiếu scope với lỗi cấu hình Google: %j", async (detail, code, httpStatus) => {
    db.googleOAuthConnection.findUnique.mockResolvedValue({ scope: GOOGLE_MEET_CREATE_SCOPE,
      accessTokenEncrypted: encryptGoogleSecret("test-access", TEST_KEY), accessTokenExpiresAt: new Date(Date.now() + 3600000) });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { details: [detail] } }), { status: 403 })));
    await expect(createGoogleMeetSpace("user-a")).rejects.toMatchObject({ code, httpStatus });
  });

  it("không lưu token refresh đã mất scope Meet", async () => {
    db.googleOAuthConnection.findUnique.mockResolvedValue({ scope: GOOGLE_MEET_CREATE_SCOPE,
      refreshTokenEncrypted: encryptGoogleSecret("test-refresh", TEST_KEY), accessTokenExpiresAt: new Date(Date.now() - 60000) });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ access_token: "test-access", scope: "openid email" }))));
    await expect(createGoogleMeetSpace("user-a")).rejects.toMatchObject({ code: "GOOGLE_OAUTH_RECONNECT_REQUIRED" });
    expect(db.googleOAuthConnection.update).not.toHaveBeenCalled();
  });
});
