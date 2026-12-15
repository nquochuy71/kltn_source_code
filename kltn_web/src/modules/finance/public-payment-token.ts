import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const claimsSchema = z.object({ v: z.literal(1), requestId: z.string().min(1).max(128), exp: z.number().int().positive() }).strict();
const purpose = "kltn:public-invoice-payment:v1:";

function signingKey() {
  const key = process.env.FINANCE_PAYMENT_LINK_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
  if (!key || key.length < 32) throw new Error("Chưa cấu hình khóa bảo mật liên kết thanh toán (tối thiểu 32 ký tự).");
  return key;
}

export function paymentLinkOrigin() {
  const raw = process.env.FINANCE_PUBLIC_PAYMENT_ORIGIN?.trim() || process.env.APP_URL?.trim();
  const result = z.url().safeParse(raw);
  if (!result.success) throw new Error("Cấu hình FINANCE_PUBLIC_PAYMENT_ORIGIN bằng URL HTTPS tunnel/domain công khai.");
  const url = new URL(result.data);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash
    || url.hostname === "localhost" || url.hostname.endsWith(".localhost") || !url.hostname.includes(".")
    || /^[\d.]+$/.test(url.hostname) || url.hostname.includes(":")) {
    throw new Error("FINANCE_PUBLIC_PAYMENT_ORIGIN chỉ nhận https://ten-tunnel.trycloudflare.com hoặc domain HTTPS; không thêm /api/webhooks/sepay/test hay đường dẫn khác.");
  }
  return url.origin;
}

export function signPublicPaymentToken(requestId: string, now = Date.now()) {
  const days = z.coerce.number().int().min(1).max(90).parse(process.env.FINANCE_PAYMENT_LINK_TTL_DAYS || "30");
  const claims = claimsSchema.parse({ v: 1, requestId, exp: Math.floor(now / 1000) + days * 86400 });
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", signingKey()).update(purpose + payload).digest("base64url");
  return `${payload}~${signature}`;
}

/** Authenticate before decoding claims or querying any invoice. Never log this bearer token. */
export function verifyPublicPaymentToken(token: string, now = Date.now()) {
  if (token.length > 1024 || !/^[A-Za-z0-9_-]+~[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [payload, signature] = token.split("~");
  const expected = createHmac("sha256", signingKey()).update(purpose + payload).digest();
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const claims = claimsSchema.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    return claims.exp > Math.floor(now / 1000) ? claims : null;
  } catch { return null; }
}

export function createPublicPaymentUrl(requestId: string) {
  return `${paymentLinkOrigin()}/pay/invoices/${signPublicPaymentToken(requestId)}`;
}
