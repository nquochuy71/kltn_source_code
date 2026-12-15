import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/auth", () => ({ auth: (handler: unknown) => handler }));
import { proxy } from "@/proxy";

const invoke = proxy as unknown as (request: { nextUrl: URL; auth: null; headers: Headers }) => Response;
function run(path: string) { return invoke({ nextUrl: new URL(path, "https://test.example.invalid"), auth: null, headers: new Headers() }); }
const token = `test_payload~${"A".repeat(43)}`;

describe("exact public payment route exceptions", () => {
  it.each([`/pay/invoices/${token}`, `/api/public/invoice-payments/${token}`])("allows %s to authenticate its own token without login redirect", (path) => {
    const response = run(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
  });
  it.each(["/finance", "/api/ai/knowledge", "/api/public", "/pay", "/pay/invoices", `/pay/invoices/${token}/edit`, `/api/public/invoice-payments/${token}/other`, "/api/webhooks/sepay"])('keeps "%s" session-protected', (path) => {
    const response = run(path);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://test.example.invalid/login");
  });
  it("retains only the exact authenticated SePay webhook exception", () => {
    expect(run("/api/webhooks/sepay/test").status).toBe(200);
    expect(run("/api/webhooks/sepay/test/other").status).toBe(307);
  });
});
