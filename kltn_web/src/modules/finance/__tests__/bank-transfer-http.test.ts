import { beforeEach, describe, expect, it, vi } from "vitest";
import { receiveSePayTestWebhook } from "../bank-transfer-http";
import type { SePayTestConfig } from "../bank-transfer-config";

const config: SePayTestConfig = {
  environment: "TEST",
  bankName: "MBBank",
  accountNumber: "0123456789",
  holderName: "TAI KHOAN THU NGHIEM",
  apiKey: "0123456789abcdef0123456789abcdef",
};
const payload = {
  id: 12345,
  gateway: "MBBank",
  transactionDate: "2026-10-14 10:30:00",
  accountNumber: "0123456789",
  code: "KL0123456789ABCDEF",
  content: "Thanh toan KL0123456789ABCDEF",
  transferType: "in",
  transferAmount: 6_000_000,
  referenceCode: "SBTEST12345",
};

function webhookRequest(body: BodyInit | null = JSON.stringify(payload), headers: Record<string, string> = {}) {
  return new Request("https://test.example/api/webhooks/sepay/test", {
    method: "POST",
    headers: {
      authorization: `Apikey ${config.apiKey}`,
      "content-type": "application/json",
      ...headers,
    },
    body,
  });
}

describe("SePay TEST webhook HTTP contract", () => {
  const handleTransfer = vi.fn();
  const getConfig = vi.fn();
  const dependencies = { getConfig, handleTransfer };

  beforeEach(() => {
    vi.clearAllMocks();
    getConfig.mockReturnValue(config);
    handleTransfer.mockResolvedValue({ id: "transfer-1", status: "RECORDED", duplicate: false });
  });

  it("returns 503 when configuration is disabled or incomplete without reading the payload", async () => {
    getConfig.mockImplementation(() => { throw new Error(`Private config ${config.apiKey}`); });
    const request = webhookRequest();
    const bodyGetter = vi.spyOn(request, "body", "get");
    const response = await receiveSePayTestWebhook(request, dependencies);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, message: "SePay Test mode chưa được cấu hình." });
    expect(bodyGetter).not.toHaveBeenCalled();
    expect(handleTransfer).not.toHaveBeenCalled();
  });

  it.each(["", "Apikey wrong-key", `Bearer ${config.apiKey}`])(
    "rejects unauthorized requests before reading the body: %s",
    async (authorization) => {
      const request = webhookRequest("not-json", { authorization });
      const bodyGetter = vi.spyOn(request, "body", "get");
      const response = await receiveSePayTestWebhook(request, dependencies);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ success: false, message: "Không xác thực được webhook." });
      expect(bodyGetter).not.toHaveBeenCalled();
      expect(handleTransfer).not.toHaveBeenCalled();
    },
  );

  it("passes validated exact money and a normalized timestamp to the financial service", async () => {
    const response = await receiveSePayTestWebhook(webhookRequest(), dependencies);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ success: true, duplicate: false, status: "RECORDED" });
    expect(handleTransfer).toHaveBeenCalledOnce();
    expect(handleTransfer).toHaveBeenCalledWith(expect.objectContaining({
      id: "12345", transferAmount: 6_000_000n, transactionDate: new Date("2026-10-14T03:30:00.000Z"),
    }));
  });

  it.each(["PENDING_MATCH", "IGNORED"])("acknowledges durably stored %s events rather than triggering retries", async (status) => {
    handleTransfer.mockResolvedValue({ id: "transfer-1", status, duplicate: false, reason: "Need review" });
    const response = await receiveSePayTestWebhook(webhookRequest(), dependencies);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, duplicate: false, status });
  });

  it("acknowledges an identical replay but reports that it was a duplicate", async () => {
    handleTransfer.mockResolvedValue({ id: "transfer-1", status: "RECORDED", duplicate: true });
    const response = await receiveSePayTestWebhook(webhookRequest(), dependencies);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, duplicate: true, status: "RECORDED" });
  });

  it("does not acknowledge failed financial writes and does not leak private error details", async () => {
    handleTransfer.mockRejectedValue(new Error(`Internal failure ${config.apiKey}`));
    const response = await receiveSePayTestWebhook(webhookRequest(), dependencies);
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({ success: false, message: "Chưa ghi nhận được giao dịch. Vui lòng gửi lại." });
    expect(JSON.stringify(body)).not.toContain(config.apiKey);
  });

  it("reports conflicting replays separately from transient failures", async () => {
    const conflict = new Error("same ID, different amount");
    handleTransfer.mockRejectedValue(conflict);
    const isConflict = vi.fn((error: unknown) => error === conflict);
    const response = await receiveSePayTestWebhook(webhookRequest(), { ...dependencies, isConflict });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      success: false, message: "Mã giao dịch đã tồn tại với dữ liệu khác. Cần kiểm tra nhật ký đối soát.",
    });
    expect(isConflict).toHaveBeenCalledWith(conflict);
  });

  it("rejects non-POST requests before loading configuration or calling the handler", async () => {
    const response = await receiveSePayTestWebhook(new Request("https://test.example/api/webhooks/sepay/test"), dependencies);
    expect(response.status).toBe(405);
    expect((await response.json()).success).toBe(false);
    expect(getConfig).not.toHaveBeenCalled();
    expect(handleTransfer).not.toHaveBeenCalled();
  });

  it.each(["text/plain", "application/x-www-form-urlencoded", "application/json-invalid", ""])(
    "rejects unsupported content types before reading the body: %s",
    async (contentType) => {
      const request = webhookRequest("not-json", { "content-type": contentType });
      const bodyGetter = vi.spyOn(request, "body", "get");
      const response = await receiveSePayTestWebhook(request, dependencies);
      expect(response.status).toBe(415);
      expect(bodyGetter).not.toHaveBeenCalled();
      expect(handleTransfer).not.toHaveBeenCalled();
    },
  );

  it("accepts JSON with an explicit charset", async () => {
    const response = await receiveSePayTestWebhook(webhookRequest(JSON.stringify(payload), {
      "content-type": "Application/JSON; charset=utf-8",
    }), dependencies);
    expect(response.status).toBe(200);
    expect(handleTransfer).toHaveBeenCalledOnce();
  });

  it.each(["", "{", "<html>not-json</html>", "null", "[]", JSON.stringify({ ...payload, transferAmount: -1 })])(
    "rejects malformed JSON or invalid payloads before service access: %s",
    async (body) => {
      const response = await receiveSePayTestWebhook(webhookRequest(body), dependencies);
      expect(response.status).toBe(400);
      expect((await response.json()).success).toBe(false);
      expect(handleTransfer).not.toHaveBeenCalled();
    },
  );

  it("rejects an absent body", async () => {
    const response = await receiveSePayTestWebhook(webhookRequest(null), dependencies);
    expect(response.status).toBe(400);
    expect(handleTransfer).not.toHaveBeenCalled();
  });

  it("rejects declared oversize bodies without consuming their stream", async () => {
    const request = webhookRequest(JSON.stringify(payload), { "content-length": String(32 * 1024 + 1) });
    const bodyGetter = vi.spyOn(request, "body", "get");
    const response = await receiveSePayTestWebhook(request, dependencies);
    expect(response.status).toBe(413);
    expect(bodyGetter).not.toHaveBeenCalled();
    expect(handleTransfer).not.toHaveBeenCalled();
  });

  it("accepts an exactly 32 KiB JSON body including trailing JSON whitespace", async () => {
    const body = JSON.stringify(payload).padEnd(32 * 1024, " ");
    const response = await receiveSePayTestWebhook(webhookRequest(body), dependencies);
    expect(response.status).toBe(200);
    expect(handleTransfer).toHaveBeenCalledOnce();
  });

  it("bounds actual streamed bytes even when Content-Length understates the body", async () => {
    const cancel = vi.fn();
    const chunks = [new Uint8Array(16 * 1024), new Uint8Array(16 * 1024), new Uint8Array(1)];
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = chunks.shift();
        if (next) controller.enqueue(next);
        else controller.close();
      },
      cancel,
    });
    const options: RequestInit & { duplex: "half" } = {
      method: "POST", body: stream, duplex: "half",
      headers: { authorization: `Apikey ${config.apiKey}`, "content-type": "application/json", "content-length": "1" },
    };
    const response = await receiveSePayTestWebhook(new Request("https://test.example/api/webhooks/sepay/test", options), dependencies);
    expect(response.status).toBe(413);
    expect(cancel).toHaveBeenCalledOnce();
    expect(handleTransfer).not.toHaveBeenCalled();
  });

  it("measures UTF-8 bytes rather than JavaScript string length", async () => {
    const body = JSON.stringify({ ...payload, padding: "đ".repeat(17_000) });
    expect(body.length).toBeLessThan(32 * 1024);
    const response = await receiveSePayTestWebhook(webhookRequest(body), dependencies);
    expect(response.status).toBe(413);
    expect(handleTransfer).not.toHaveBeenCalled();
  });

  it("rejects malformed UTF-8 instead of silently replacing invalid bytes", async () => {
    const response = await receiveSePayTestWebhook(webhookRequest(new Uint8Array([0xc3, 0x28])), dependencies);
    expect(response.status).toBe(400);
    expect(handleTransfer).not.toHaveBeenCalled();
  });
});
