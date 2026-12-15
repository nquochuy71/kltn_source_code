import "server-only";
import { createHash } from "node:crypto";
import { MISA_BASE_URL, type MisaConfig } from "./misa-config";

type JsonRecord = Record<string, unknown>;
export function misaField(value: unknown, name: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const key = Object.keys(value).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? (value as JsonRecord)[key] : undefined;
}
export function misaData(value: unknown): unknown {
  for (let i = 0; i < 2 && typeof value === "string"; i++) {
    try { value = JSON.parse(value); } catch { break; }
  }
  return value;
}
export function misaRows(value: unknown): JsonRecord[] {
  const parsed = misaData(value);
  if (!Array.isArray(parsed) || parsed.some((row) => !row || typeof row !== "object" || Array.isArray(row))) throw new Error("MISA trả về danh sách không đúng định dạng.");
  return parsed;
}
export function misaText(value: unknown): string | null { return typeof value === "string" && value.length > 0 ? value : null; }
export function misaCode(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(value) ? value : null;
}

type Operation = "TOKEN" | "TEMPLATES" | "CERTIFICATES" | "PREVIEW" | "PUBLISH" | "STATUS" | "DOWNLOAD" | "API";
const operationLabels: Record<Operation, string> = { TOKEN: "lấy token", TEMPLATES: "lấy mẫu hóa đơn", CERTIFICATES: "lấy chứng thư số", PREVIEW: "xem trước hóa đơn", PUBLISH: "gửi phát hành", STATUS: "tra cứu trạng thái", DOWNLOAD: "tải hóa đơn", API: "gọi API" };
function operationFor(path: string): Operation {
  if (path.startsWith("/invoice/token")) return "TOKEN";
  if (path.startsWith("/invoice/templates")) return "TEMPLATES";
  if (path.startsWith("/invoice/get-certificates")) return "CERTIFICATES";
  if (path.startsWith("/invoice/unpublishview")) return "PREVIEW";
  if (path.startsWith("/invoice/publishing")) return "PUBLISH";
  if (path.startsWith("/invoice/status")) return "STATUS";
  if (path.startsWith("/invoice/Download")) return "DOWNLOAD";
  return "API";
}
function failureHint(code: string) {
  if (code === "TIMEOUT" || code === "CONNECT_TIMEOUT") return "Hết thời gian chờ MISA phản hồi; kiểm tra đường truyền.";
  if (code === "DNS_ERROR") return "Không phân giải được tên miền MISA; kiểm tra DNS/mạng.";
  if (code === "TLS_ERROR") return "Không xác minh được chứng chỉ HTTPS; kiểm tra ngày giờ máy, proxy hoặc phần mềm kiểm tra HTTPS. Không tắt xác minh TLS.";
  if (code === "NETWORK_BLOCKED") return "Kết nối bị chặn bởi quyền mạng, firewall hoặc môi trường chạy Node.js.";
  if (code === "CONNECTION_ERROR") return "Kết nối bị từ chối hoặc ngắt giữa chừng.";
  if (code === "REDIRECT_BLOCKED") return "API trả chuyển hướng ngoài hợp đồng kết nối; không tự chuyển tiếp thông tin xác thực.";
  if (code === "HTTP_401" || code === "HTTP_403") return "MISA từ chối xác thực hoặc quyền ứng dụng; kiểm tra tài khoản kiểm thử và thông tin kết nối.";
  if (code === "HTTP_429") return "Đã vượt giới hạn gọi API MISA; chờ rồi kiểm tra lại.";
  if (/^HTTP_5\d\d$/.test(code)) return "Máy chủ MISA trả lỗi; kiểm tra lại sau.";
  return "MISA chưa trả kết quả hợp lệ. Kiểm tra mã lỗi và cấu hình kết nối.";
}
export class MisaApiError extends Error {
  constructor(public code: string, public operation: Operation = "API", public providerRejected = false) {
    super(`MISA — ${operationLabels[operation]}: ${failureHint(code)} (${code}).${operation === "PUBLISH" ? " Chưa rõ kết quả: chỉ tra cứu, không tự gửi phát hành lại." : ""}`);
  }
}
function networkCode(error: unknown): string {
  const outer = error && typeof error === "object" ? error as { name?: string; code?: string; cause?: { code?: string; errors?: Array<{ code?: string }> } } : {};
  const code = outer.cause?.code ?? outer.code ?? outer.cause?.errors?.[0]?.code;
  if (outer.name === "TimeoutError" || outer.name === "AbortError" || code === "UND_ERR_HEADERS_TIMEOUT" || code === "UND_ERR_BODY_TIMEOUT") return "TIMEOUT";
  if (code === "UND_ERR_CONNECT_TIMEOUT" || code === "ETIMEDOUT") return "CONNECT_TIMEOUT";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "DNS_ERROR";
  if (code === "EACCES" || code === "EPERM") return "NETWORK_BLOCKED";
  if (code && ["CERT_HAS_EXPIRED", "CERT_NOT_YET_VALID", "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "ERR_TLS_CERT_ALTNAME_INVALID"].includes(code)) return "TLS_ERROR";
  if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "UND_ERR_SOCKET") return "CONNECTION_ERROR";
  return "NETWORK_ERROR";
}
const tokenCache = new Map<string, { token: string; expires: number }>();
const tokenRequests = new Map<string, Promise<string>>();

async function transport(path: string, headers: Record<string, string>, body?: unknown, timeout = 30_000, deadline?: number) {
  const operation = operationFor(path);
  const remaining = deadline === undefined ? timeout : Math.min(timeout, deadline - Date.now());
  // A resumed worker must not start a new POST after its dispatch lease expired.
  if (remaining <= 0) throw new MisaApiError("TIMEOUT", operation);
  let response: Response;
  try {
    response = await fetch(`${MISA_BASE_URL}${path}`, {
      method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(remaining),
    });
  } catch (error) { throw new MisaApiError(networkCode(error), operation); }
  if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new MisaApiError(response.status >= 300 && response.status < 400 ? "REDIRECT_BLOCKED" : `HTTP_${response.status}`, operation); }
  const reader = response.body?.getReader();
  if (!reader) throw new MisaApiError("EMPTY_RESPONSE", operation);
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 12 * 1024 * 1024) { await reader.cancel(); throw new MisaApiError("RESPONSE_TOO_LARGE", operation); }
      chunks.push(value);
    }
    let data: unknown;
    try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new MisaApiError("INVALID_JSON", operation); }
    if (misaField(data, "Success") !== true) throw new MisaApiError(misaCode(misaField(data, "ErrorCode")) ?? "REQUEST_REJECTED", operation, true);
    return data;
  } catch (error) { if (error instanceof MisaApiError) throw error; throw new MisaApiError(networkCode(error), operation); }
}
async function token(config: MisaConfig) {
  const key = createHash("sha256").update(JSON.stringify([config.accountKey, config.clientSecret, config.password])).digest("hex");
  const cached = tokenCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.token;
  const pending = tokenRequests.get(key);
  if (pending) return pending;
  const request = (async () => {
    const result = await transport("/invoice/token", { ClientID: config.clientId, ClientSecret: config.clientSecret }, {
      taxcode: config.taxCode, username: config.username, password: config.password,
    });
    const value = misaText(misaData(misaField(result, "Data")));
    if (!value || /[\r\n]/.test(value)) throw new MisaApiError("INVALID_TOKEN", "TOKEN");
    // Shorter than MISA's documented lifetime; never persist or expose credentials/tokens.
    tokenCache.clear(); tokenCache.set(key, { token: value, expires: Date.now() + 60 * 60_000 });
    return value;
  })();
  tokenRequests.set(key, request);
  try { return await request; } finally { tokenRequests.delete(key); }
}
export async function misaRequest(config: MisaConfig, path: string, body?: unknown, timeout?: number, deadline?: number) {
  return transport(path, { ClientID: config.clientId, Authorization: `Bearer ${await token(config)}` }, body, timeout, deadline);
}

export function safeMisaUrl(raw: unknown) {
  const value = misaText(misaData(raw));
  if (!value) throw new MisaApiError("INVALID_PREVIEW_URL", "PREVIEW");
  let url: URL;
  try { url = new URL(value); } catch { throw new MisaApiError("INVALID_PREVIEW_URL", "PREVIEW"); }
  if (url.protocol !== "https:" || url.username || url.password || url.port || !/^(?:[a-z0-9-]+\.)*(?:meinvoice\.vn|misa\.vn|misacdn\.net)$/.test(url.hostname)) throw new MisaApiError("INVALID_PREVIEW_URL", "PREVIEW");
  return url.href;
}
