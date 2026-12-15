import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/modules/google/access", () => ({ requireActiveGoogleUser: vi.fn().mockResolvedValue({ id: "test-user" }) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/modules/google/settings", () => ({
  getGoogleOAuthCredentials: vi.fn().mockResolvedValue({ clientId: "test-client", clientSecret: "test-secret" }),
  storeGoogleOAuthConnection: vi.fn(),
}));
import { cookies } from "next/headers";
import { audit } from "@/lib/audit";
import { getGoogleOAuthCredentials, storeGoogleOAuthConnection } from "../settings";
import { GOOGLE_MEET_CREATE_SCOPE } from "../scopes";
import { GET as callback } from "@/app/api/integrations/google/callback/route";
import { GET as connect } from "@/app/api/integrations/google/connect/route";

describe("Google Meet consent callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const values: Record<string, string> = { google_oauth_state: "test-state", google_oauth_verifier: "test-verifier",
      google_oauth_user: "test-user", google_oauth_return_to: "/messages" };
    vi.mocked(cookies).mockResolvedValue({ get: (name: string) => values[name] ? { value: values[name] } : undefined } as Awaited<ReturnType<typeof cookies>>);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([undefined, "openid email profile"])("hiển thị cấp quyền lại, không lưu kết nối thiếu quyền Meet: %s", async scope => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ access_token: "test-access", refresh_token: "test-refresh", scope })));
    vi.stubGlobal("fetch", fetchMock);
    const response = await callback(new Request("http://localhost/api/integrations/google/callback?code=test-code&state=test-state"));
    expect(response.headers.get("location")).toBe("/messages?google=missing_permissions");
    expect(response.cookies.get("google_oauth_state")?.value).toBe("");
    expect(storeGoogleOAuthConnection).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lưu quyền Meet và quay lại tên miền công khai sau callback thành công", async () => {
    vi.stubEnv("APP_URL", "https://erp.example.com");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "test-access", refresh_token: "test-refresh", scope: "openid " + GOOGLE_MEET_CREATE_SCOPE })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ email: "test@example.invalid" })));
    vi.stubGlobal("fetch", fetchMock);
    const response = await callback(new Request("http://0.0.0.0:3000/api/integrations/google/callback?code=new-code&state=test-state"));
    const location = response.headers.get("location");
    expect(location).toBe("/messages?google=connected");
    expect(new URL(location!, "https://erp.example.com/api/integrations/google/callback").href).toBe("https://erp.example.com/messages?google=connected");
    expect(fetchMock.mock.calls[0][1].body.get("redirect_uri")).toBe("https://erp.example.com/api/integrations/google/callback");
    expect(storeGoogleOAuthConnection).toHaveBeenCalledWith("test-user", expect.objectContaining({ scope: "openid " + GOOGLE_MEET_CREATE_SCOPE }), "test@example.invalid");
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("quay về Thảo luận khi callback không có dữ liệu phiên hợp lệ", async () => {
    vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as unknown as Awaited<ReturnType<typeof cookies>>);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await callback(new Request("http://0.0.0.0:3000/api/integrations/google/callback?code=test-code&state=test-state"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/messages?google=invalid_state");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storeGoogleOAuthConnection).not.toHaveBeenCalled();
  });

  it("quay về Thảo luận nếu chưa cấu hình được lượt kết nối", async () => {
    vi.mocked(getGoogleOAuthCredentials).mockRejectedValueOnce(new Error("Missing configuration"));
    const response = await connect(new Request("http://0.0.0.0:3000/api/integrations/google/connect"));
    expect(response.headers.get("location")).toBe("/messages?google=configuration_error");
  });
});
