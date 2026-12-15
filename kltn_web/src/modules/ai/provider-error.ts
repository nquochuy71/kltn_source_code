import { AppError } from "@/lib/errors";

export type AiRateLimitKind = "tokens" | "requests" | "quota" | "request_too_large";
export type AiQuotaLimit = { unit: "tokens" | "requests"; windowMs: number; limit: number };
export type AiProviderRetryMetadata = {
  errorOrigin?: "upstream" | "cooldown";
  retryAfterMs?: number;
  rateLimitKind?: AiRateLimitKind;
  quotaUnavailable?: boolean;
  quotaLimits?: AiQuotaLimit[];
};

/** Google RPC details: retain only numeric limits/delay and an enum category.
 * Never retain descriptions, dimensions (project IDs), links or provider text. */
function googleRetryMetadata(record: Record<string, unknown>): AiProviderRetryMetadata {
  let retryAfterMs: number | undefined;
  let quotaUnavailable = false;
  let daily = false;
  let minuteUnit: "tokens" | "requests" | undefined;
  const quotaLimits: AiQuotaLimit[] = [];
  for (const raw of Array.isArray(record.details) ? record.details.slice(0, 32) : []) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (item["@type"] === "type.googleapis.com/google.rpc.RetryInfo") {
      const duration = typeof item.retryDelay === "string" && /^(?:\d+)(?:\.\d{1,9})?s$/.test(item.retryDelay)
        ? Number(item.retryDelay.slice(0, -1)) * 1000 : undefined;
      if (duration !== undefined && Number.isFinite(duration)) retryAfterMs = Math.max(retryAfterMs ?? 0, Math.ceil(duration));
    }
    if (item["@type"] !== "type.googleapis.com/google.rpc.QuotaFailure") continue;
    for (const entry of Array.isArray(item.violations) ? item.violations.slice(0, 32) : []) {
      if (!entry || typeof entry !== "object") continue;
      const violation = entry as Record<string, unknown>;
      const identifier = [violation.quotaId, violation.quotaMetric]
        .filter((value): value is string => typeof value === "string").map((value) => value.slice(0, 256)).join(" ");
      daily ||= /per.?day|daily/i.test(identifier);
      if (/per.?minute/i.test(identifier)) {
        if (/token/i.test(identifier)) minuteUnit = "tokens";
        else if (/request/i.test(identifier) && !minuteUnit) minuteUnit = "requests";
      }
      const rawLimit = violation.quotaValue;
      const limit = typeof rawLimit === "number" ? rawLimit
        : typeof rawLimit === "string" && /^\d+$/.test(rawLimit) ? Number(rawLimit) : undefined;
      if (limit === 0) quotaUnavailable = true;
      const windowMs = /per.?minute/i.test(identifier) ? 60_000 : /per.?day|daily/i.test(identifier) ? 86_400_000 : undefined;
      if (!limit || !Number.isSafeInteger(limit) || !windowMs) continue;
      const unitIdentifier = [violation.quotaId, violation.quotaMetric]
        .find((value): value is string => typeof value === "string" && /token|request/i.test(value)) ?? "";
      const unit = /token/i.test(unitIdentifier) ? "tokens" : /request/i.test(unitIdentifier) ? "requests" : null;
      if (unit) quotaLimits.push({ unit, windowMs, limit });
    }
  }
  return {
    retryAfterMs, quotaUnavailable,
    rateLimitKind: quotaUnavailable || daily ? "quota" : minuteUnit,
    ...(quotaLimits.length ? { quotaLimits } : {}),
  };
}

export function parseRetryAfterMs(value: string | null, now = Date.now()): number | undefined {
  if (!value?.trim()) return undefined;
  const text = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const ms = Number(text) * 1000;
    return Number.isFinite(ms) ? Math.ceil(ms) : undefined;
  }
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - now) : undefined;
}

function formatProviderWait(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.ceil(ms / 1000))} giây`;
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} phút`;
  return `${Math.floor(minutes / 60)} giờ${minutes % 60 ? ` ${minutes % 60} phút` : ""}`;
}

/** Only safe status/code/category/numeric metadata survive; never provider text. */
export class AiProviderRequestError extends AppError {
  readonly errorOrigin: "upstream" | "cooldown";
  readonly retryAfterMs?: number;
  readonly rateLimitKind?: AiRateLimitKind;
  readonly quotaUnavailable?: boolean;
  readonly quotaLimits?: AiQuotaLimit[];
  constructor(
    label: string,
    readonly upstreamStatus: number,
    readonly upstreamCode: string | number | null,
    metadata: AiProviderRetryMetadata = {},
  ) {
    const reportedWait = metadata.retryAfterMs !== undefined && metadata.retryAfterMs > 0
      ? ` Nhà cung cấp yêu cầu chờ khoảng ${formatProviderWait(metadata.retryAfterMs)} trước khi kiểm tra lại.` : "";
    const dailyLimits = metadata.quotaLimits?.filter((item) => item.windowMs === 86_400_000)
      .map((item) => `${item.limit} ${item.unit === "requests" ? "lượt gọi" : "token"}/ngày`).join(", ");
    const reportedQuota = dailyLimits ? ` Giới hạn nhà cung cấp trả về: ${dailyLimits}.` : "";
    const reason = upstreamStatus === 401 || upstreamStatus === 403
      ? "Thông tin xác thực không hợp lệ hoặc không có quyền sử dụng model."
      : upstreamStatus === 429
        ? metadata.quotaUnavailable
          ? "Nhà cung cấp chưa cấp quota cho model này. Vui lòng kiểm tra hạn mức/gói của project; chờ rồi gửi lại không tự tạo thêm quota."
          : metadata.rateLimitKind === "quota"
            ? `Đã chạm quota ngày hoặc hạn mức gói.${reportedQuota}${reportedWait}${metadata.errorOrigin === "cooldown" ? " Hệ thống chưa gửi thêm yêu cầu tới nhà cung cấp trong thời gian này." : ""}`
            : metadata.rateLimitKind === "request_too_large"
              ? "Một lượt gửi vượt hạn mức token của nhà cung cấp. Hãy thu hẹp ngữ cảnh/tài liệu; chờ rồi gửi lại nguyên yêu cầu không giải quyết được."
              : metadata.retryAfterMs !== undefined
                ? `Đang giới hạn lượt gọi/token. Có thể thử lại sau ít nhất ${Math.max(1, Math.ceil(metadata.retryAfterMs / 1000))} giây.`
                : "Đã chạm giới hạn lượt gọi/token hoặc hạn mức của nhà cung cấp. Vui lòng chờ hạn mức phục hồi."
        : upstreamStatus === 400 || upstreamStatus === 422
          ? "Model từ chối cấu hình công cụ hoặc tham số của yêu cầu."
          : upstreamStatus === 404
            ? "Không có model/endpoint phù hợp với cấu hình hiện tại. Kiểm tra mã model, hỗ trợ công cụ/tham số và chính sách nhà cung cấp."
            : "Nhà cung cấp đang gặp sự cố khi tạo phản hồi.";
    super("AI_PROVIDER_ERROR", `${label}: ${reason} (HTTP ${upstreamStatus})`, 502);
    this.errorOrigin = metadata.errorOrigin ?? "upstream";
    this.retryAfterMs = metadata.retryAfterMs;
    this.rateLimitKind = metadata.rateLimitKind;
    this.quotaUnavailable = metadata.quotaUnavailable;
    this.quotaLimits = metadata.quotaLimits;
  }
}

export function assertProviderPayload(payload: unknown, label: string, httpStatus = 200, headers?: Headers): void {
  const error = payload && typeof payload === "object"
    ? (payload as { error?: unknown }).error
    : undefined;
  if (httpStatus < 400 && !error) return;
  const record = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const rawCode = record.code;
  const code = typeof rawCode === "number"
    ? rawCode
    : typeof rawCode === "string" && /^[\w.-]{1,80}$/.test(rawCode) ? rawCode : null;
  const numericCode = typeof code === "number" ? code : Number(code);
  const status = httpStatus >= 400
    ? httpStatus
    : Number.isInteger(numericCode) && numericCode >= 400 && numericCode <= 599
      ? numericCode
      : 502;
  // Extract only a category and numeric retry delay, never retain the raw message.
  const message = typeof record.message === "string" ? record.message.slice(0, 4000) : "";
  const google: AiProviderRetryMetadata = label === "Gemini" && status >= 400 ? googleRetryMetadata(record) : {};
  const rateLimitKind: AiRateLimitKind | undefined = status !== 429 ? undefined
    : google.rateLimitKind ?? (/request too large|reduce (?:your )?(?:message|prompt|request)|requested\s*[:=]?\s*\d+.*(?:exceeds|greater than)/i.test(message) ? "request_too_large"
      : /insufficient_quota|daily|per day|\b[RT]PD\b/i.test(`${code ?? ""} ${message}`)
        || (label !== "Gemini" && /billing/i.test(message)) ? "quota"
        : /tokens per minute|\b[IO]?TPM\b/i.test(message) ? "tokens"
          : /requests per minute|\bRPM\b/i.test(message) ? "requests" : undefined);
  const delays = [parseRetryAfterMs(headers?.get("retry-after") ?? null), google.retryAfterMs]
    .filter((value): value is number => value !== undefined);
  throw new AiProviderRequestError(label, status, code, {
    ...google, retryAfterMs: delays.length ? Math.max(...delays) : undefined, rateLimitKind,
  });
}

export function isRetryableAiProviderError(error: unknown): boolean {
  if (error instanceof AiProviderRequestError) {
    if (error.rateLimitKind === "quota" || error.rateLimitKind === "request_too_large") return false;
    return error.upstreamStatus === 429 || error.upstreamStatus >= 500;
  }
  return error instanceof AppError && [
    "AI_EMPTY_RESPONSE", "AI_PROVIDER_TIMEOUT", "AI_PROVIDER_UNAVAILABLE", "AI_TOOL_REQUIRED",
  ].includes(error.code);
}

/** Never shorten a provider's cooldown or wait indefinitely in an interactive request. */
export function aiProviderRetryDelay(error: unknown): number | null {
  if (!isRetryableAiProviderError(error)) return null;
  const delay = error instanceof AiProviderRequestError
    ? error.retryAfterMs ?? (error.upstreamStatus === 429 ? 60_000 : 800) : 800;
  return delay <= 60_000 ? delay : null;
}
