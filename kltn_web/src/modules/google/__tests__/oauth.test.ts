import { describe, expect, it } from "vitest";
import {
  buildGoogleAuthorizationUrl,
  createPkceChallenge,
  getGoogleOAuthResultPath,
  GOOGLE_OAUTH_SCOPES,
  isValidOAuthState,
  normalizeReturnTo,
} from "../oauth";

describe("Google OAuth request", () => {
  it("gửi state, PKCE, offline access và đúng scope tạo Meet", () => {
    const url = buildGoogleAuthorizationUrl({
      clientId: "client-id",
      redirectUri: "https://erp.example.com/api/integrations/google/callback",
      state: "safe-state",
      codeChallenge: createPkceChallenge("verifier"),
      workspaceDomain: "example.com",
    });

    expect(url.searchParams.get("state")).toBe("safe-state");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")?.split(" ")).toEqual(GOOGLE_OAUTH_SCOPES);
    expect(url.searchParams.get("hd")).toBe("example.com");
  });

  it("đối chiếu state và chặn open redirect", () => {
    expect(isValidOAuthState("same-state", "same-state")).toBe(true);
    expect(isValidOAuthState("same-state", "other-state")).toBe(false);
    expect(normalizeReturnTo("/messages?tab=chat")).toBe("/messages?tab=chat");
    expect(normalizeReturnTo("//evil.example")).toBe("/messages");
    expect(normalizeReturnTo("https://evil.example")).toBe("/messages");
  });

  it("giữ trang nội bộ, bộ lọc và vị trí khi trả kết quả", () => {
    expect(getGoogleOAuthResultPath("/settings/google?tab=oauth#account", "connected"))
      .toBe("/settings/google?tab=oauth&google=connected#account");
  });
});
