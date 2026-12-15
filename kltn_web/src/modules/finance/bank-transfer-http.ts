import { getSePayTestConfig, verifySePayApiKey, type SePayTestConfig } from "./bank-transfer-config";
import { sePayTransferSchema, type SePayTransfer } from "./bank-transfer-schema";

const MAX_WEBHOOK_BYTES = 32 * 1024;

type WebhookResult = { id: string; status: string; duplicate: boolean; reason?: string };
type WebhookDependencies = {
  getConfig?: () => SePayTestConfig;
  handleTransfer: (transfer: SePayTransfer) => Promise<WebhookResult>;
  isConflict?: (error: unknown) => boolean;
};

function reply(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function boundedBody(request: Request): Promise<string> {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_WEBHOOK_BYTES) throw new RangeError("body too large");
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_WEBHOOK_BYTES) {
        await reader.cancel();
        throw new RangeError("body too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export async function receiveSePayTestWebhook(request: Request, dependencies: WebhookDependencies): Promise<Response> {
  if (request.method !== "POST") return reply(405, { success: false, message: "Chỉ hỗ trợ POST." });
  let config: SePayTestConfig;
  try { config = (dependencies.getConfig ?? getSePayTestConfig)(); }
  catch { return reply(503, { success: false, message: "SePay Test mode chưa được cấu hình." }); }
  if (!verifySePayApiKey(request.headers.get("authorization"), config.apiKey)) {
    return reply(401, { success: false, message: "Không xác thực được webhook." });
  }
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get("content-type") ?? "")) {
    return reply(415, { success: false, message: "Webhook phải gửi JSON." });
  }
  let body: unknown;
  try { body = JSON.parse(await boundedBody(request)); }
  catch (error) {
    return reply(error instanceof RangeError ? 413 : 400, { success: false, message: "Nội dung webhook không hợp lệ hoặc quá lớn." });
  }
  const parsed = sePayTransferSchema.safeParse(body);
  if (!parsed.success) return reply(400, { success: false, message: "Thông tin giao dịch SePay không hợp lệ." });
  try {
    const result = await dependencies.handleTransfer(parsed.data);
    // PENDING_MATCH is durably stored: acknowledge it instead of requesting retries.
    return reply(200, { success: true, duplicate: result.duplicate, status: result.status });
  } catch (error) {
    if (dependencies.isConflict?.(error)) return reply(409, { success: false, message: "Mã giao dịch đã tồn tại với dữ liệu khác. Cần kiểm tra nhật ký đối soát." });
    // Do not acknowledge a failed financial transaction; SePay can retry.
    return reply(503, { success: false, message: "Chưa ghi nhận được giao dịch. Vui lòng gửi lại." });
  }
}
