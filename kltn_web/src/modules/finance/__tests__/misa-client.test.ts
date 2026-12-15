import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getMisaConfig, MISA_BASE_URL } from "../misa-config";
import { misaData, misaField, misaRequest, misaRows, safeMisaUrl } from "../misa-client";
import { buildMisaPayload } from "../misa-payload";
import { buildInvoiceDataSnapshot } from "../invoice-data";
const fetcher = vi.fn();
const secret = "test-only-placeholder-secret";
beforeEach(() => {
  vi.stubGlobal("fetch", fetcher); fetcher.mockReset();
  vi.stubEnv("MISA_TEST_ENABLED", "true"); vi.stubEnv("MISA_TEST_CLIENT_ID", crypto.randomUUID());
  vi.stubEnv("MISA_TEST_CLIENT_SECRET", secret); vi.stubEnv("MISA_TEST_TAX_CODE", "0101243150-733");
  vi.stubEnv("MISA_TEST_USERNAME", "test@example.invalid"); vi.stubEnv("MISA_TEST_PASSWORD", "test-only-password");
  vi.stubEnv("MISA_TEST_SERIES", "1K26TYY"); vi.stubEnv("MISA_TEST_CERTIFICATE_SERIAL", "ABC123");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("MISA gateway, credentials and nested data", () => {
  it("requires the explicit enable switch and a valid configured test-account tax code", () => {
    expect(getMisaConfig().series).toBe("1K26TYY");
    vi.stubEnv("MISA_TEST_TAX_CODE", "not-a-tax-code"); expect(() => getMisaConfig()).toThrow("Cấu hình");
    vi.stubEnv("MISA_TEST_ENABLED", "false"); expect(() => getMisaConfig()).toThrow("chưa bật");
  });
  it("uses an explicitly supplied tax date, leaving the internal document date unchanged", () => {
    const snapshot = buildInvoiceDataSnapshot({ invoiceId: "i", sellerName: "", sellerTaxCode: "", sellerAddress: "", sellerPhone: "", sellerBankAccount: "", buyerAddress: "Địa chỉ thử", description: "Dịch vụ thử", issueDate: "2025-10-01", paymentMethod: "CK" }, { number: "INV-2025-000001", amount: 1080000n, vatPercent: 8, period: "2025-10", customer: { name: "Khách thử", taxCode: "0310000000" } });
    expect(buildMisaPayload(snapshot, crypto.randomUUID(), "1K26TYY", "2026-11-20").InvDate).toBe("2026-11-20");
    expect(snapshot.issueDate).toBe("2025-10-01");
    expect(() => buildMisaPayload(snapshot, crypto.randomUUID(), "1K26TYY", "")).toThrow();
  });
  it("parses JSON-string Data and mixed envelope capitalization", () => {
    expect(misaRows(misaField({ Data: '[{"InvSeries":"1K26TYY"}]' }, "data"))).toEqual([{ InvSeries: "1K26TYY" }]);
    expect(misaData('"https://app3.meinvoice.vn/view"')).toBe("https://app3.meinvoice.vn/view");
    expect(() => misaRows("bad-json")).toThrow();
  });
  it("uses credentials only on token request and caches token for subsequent calls", async () => {
    fetcher.mockResolvedValueOnce(Response.json({ Success: true, Data: "test-only-token" }))
      .mockImplementation(async () => Response.json({ success: true, data: "[]" }));
    const config = getMisaConfig();
    await misaRequest(config, "/invoice/templates"); await misaRequest(config, "/invoice/get-certificates");
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[0][0]).toBe(`${MISA_BASE_URL}/invoice/token`);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ taxcode: "0101243150-733", username: "test@example.invalid" });
    expect(fetcher.mock.calls[1][1].headers).toMatchObject({ ClientID: config.clientId, Authorization: "Bearer test-only-token" });
    expect(fetcher.mock.calls[1][1].headers).not.toHaveProperty("ClientSecret");
    expect(fetcher.mock.calls[1][1].redirect).toBe("manual");
  });
  it("never retries publishing, and never includes provider body/credential in errors", async () => {
    fetcher.mockResolvedValueOnce(Response.json({ Success: true, Data: "test-only-token" }))
      .mockResolvedValueOnce(new Response(`<html>${secret}</html>`, { status: 503 }));
    await expect(misaRequest(getMisaConfig(), "/invoice/publishing", {})).rejects.toThrow("HTTP_503");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([
    ["ENOTFOUND", "DNS_ERROR"], ["EAI_AGAIN", "DNS_ERROR"],
    ["EACCES", "NETWORK_BLOCKED"], ["EPERM", "NETWORK_BLOCKED"],
    ["CERT_HAS_EXPIRED", "TLS_ERROR"], ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "TLS_ERROR"],
    ["UND_ERR_CONNECT_TIMEOUT", "CONNECT_TIMEOUT"], ["ECONNRESET", "CONNECTION_ERROR"],
  ])("reports %s safely at the token stage as %s", async (causeCode, expectedCode) => {
    const error = Object.assign(new Error(`sensitive request ${secret}`), { cause: { code: causeCode } });
    fetcher.mockRejectedValueOnce(error);
    let actual: unknown;
    try { await misaRequest(getMisaConfig(), "/invoice/templates"); } catch (failure) { actual = failure; }
    expect(actual).toMatchObject({ code: expectedCode, operation: "TOKEN" });
    expect((actual as Error).message).toContain("lấy token");
    expect((actual as Error).message).not.toContain(secret);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("reports preview timeout separately and never retries the POST", async () => {
    fetcher.mockResolvedValueOnce(Response.json({ Success: true, Data: "test-only-token" }))
      .mockRejectedValueOnce(new DOMException("private diagnostic detail", "TimeoutError"));
    await expect(misaRequest(getMisaConfig(), "/invoice/unpublishview", {})).rejects.toMatchObject({ code: "TIMEOUT", operation: "PREVIEW" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("does not follow redirects with credentials, and identifies the redirect explicitly", async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 307, headers: { Location: "https://untrusted.example.invalid/" } }));
    await expect(misaRequest(getMisaConfig(), "/invoice/templates")).rejects.toMatchObject({ code: "REDIRECT_BLOCKED", operation: "TOKEN" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("keeps the operation when a response body is interrupted", async () => {
    fetcher.mockResolvedValueOnce(Response.json({ Success: true, Data: "test-only-token" }))
      .mockResolvedValueOnce(new Response(new ReadableStream({ start(controller) { controller.error(Object.assign(new Error(secret), { code: "ECONNRESET" })); } })));
    await expect(misaRequest(getMisaConfig(), "/invoice/get-certificates")).rejects.toMatchObject({ code: "CONNECTION_ERROR", operation: "CERTIFICATES" });
  });
  it("rejects HTML, malformed JSON and unsafe error codes without echoing content", async () => {
    fetcher.mockResolvedValueOnce(new Response(`<html>${secret}</html>`));
    await expect(misaRequest(getMisaConfig(), "/invoice/templates")).rejects.toThrow("INVALID_JSON");
    fetcher.mockResolvedValueOnce(Response.json({ Success: false, ErrorCode: `bad ${secret}` }));
    await expect(misaRequest(getMisaConfig(), "/invoice/templates")).rejects.toThrow("REQUEST_REJECTED");
  });
  it.each(["http://app3.meinvoice.vn/v", "https://meinvoice.vn.evil.test/v", "javascript:alert(1)", "https://user:password@app3.meinvoice.vn/v", "https://localhost/v"])("rejects unsafe preview URL %s", (url) => {
    expect(() => safeMisaUrl(url)).toThrow("INVALID_PREVIEW_URL");
  });
  it("allows HTTPS MISA-owned preview links", () => { expect(safeMisaUrl("https://app3.meinvoice.vn/view?a=1")).toContain("app3.meinvoice.vn"); });
});
describe("one-line VND invoice mapping", () => {
  const snapshot = buildInvoiceDataSnapshot({ invoiceId: "i", sellerName: "Demo seller", sellerTaxCode: "0300000000", sellerAddress: "Demo address", sellerPhone: "", sellerBankAccount: "", buyerAddress: "Test address", description: "Dịch vụ thử nghiệm", issueDate: "2026-10-15", paymentMethod: "TM/CK" }, { number: "INV-test", period: "2026-10", amount: 5_500_000n, vatPercent: 10, customer: { name: "Khách giả lập", taxCode: "0310000000" } });
  it("maps exact totals, keeps RefID stable and never spoofs sandbox seller or emails", () => {
    const id = crypto.randomUUID();
    const data = buildMisaPayload(snapshot, id, "1K26TYY", snapshot.issueDate);
    expect(data).toMatchObject({ RefID: id, InvTemplateNo: "1", TotalAmountWithoutVATOC: 5_000_000, TotalVATAmountOC: 500_000, TotalAmountOC: 5_500_000, IsSendEmail: false });
    expect(data).not.toHaveProperty("SellerTaxCode");
    expect(data.OriginalInvoiceDetail).toHaveLength(1);
  });
  it("rejects mismatched money, unsupported VAT, invalid RefID or wrong series year", () => {
    const id = crypto.randomUUID();
    expect(() => buildMisaPayload({ ...snapshot, gross: "1" }, id, "1K26TYY", snapshot.issueDate)).toThrow("không khớp");
    expect(() => buildMisaPayload({ ...snapshot, vatPercent: 3 }, id, "1K26TYY", snapshot.issueDate)).toThrow();
    expect(() => buildMisaPayload(snapshot, "internal-cuid", "1K26TYY", snapshot.issueDate)).toThrow();
    expect(() => buildMisaPayload(snapshot, id, "1K25TYY", snapshot.issueDate)).toThrow("Năm");
  });
});
