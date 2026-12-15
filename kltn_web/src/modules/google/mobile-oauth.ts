import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { decryptGoogleSecret, encryptGoogleSecret } from "./crypto";
import { getGoogleOAuthCredentials } from "./settings";
import { buildGoogleAuthorizationUrl, completeGoogleOAuthConnection, createPkceChallenge, generateOAuthState, generatePkceVerifier } from "./oauth";

export const MOBILE_GOOGLE_CALLBACK_PATH = "/api/mobile/integrations/google/callback";
const hashState = (state: string) => createHash("sha256").update(state).digest("hex");

export function mobileGoogleOrigin() {
  const value = process.env.GOOGLE_MOBILE_PUBLIC_ORIGIN || process.env.APP_URL;
  let url: URL;
  try { url = new URL(value || ""); } catch { throw mobileOriginError(); }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    isIP(url.hostname.replace(/^\[|\]$/g, "")) || url.hostname === "localhost" || !url.hostname.includes(".") ||
    url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local")) throw mobileOriginError();
  return url.origin;
}
function mobileOriginError() {
  return new AppError("GOOGLE_MOBILE_CALLBACK_NOT_CONFIGURED",
    "Chưa cấu hình địa chỉ HTTPS công khai để cấp quyền Google trên điện thoại. Vui lòng liên hệ quản trị viên.", 503);
}

export function validateMobileGoogleReturnUri(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw new AppError("INVALID_INPUT", "Địa chỉ quay lại ứng dụng không hợp lệ.", 422); }
  const builtApp = url.protocol === "kltnmobile:" &&
    ((url.hostname === "google-auth" && (!url.pathname || url.pathname === "/")) || (!url.hostname && url.pathname === "/google-auth"));
  const expoGo = process.env.NODE_ENV !== "production" && ["exp:", "exps:"].includes(url.protocol) && url.pathname === "/--/google-auth";
  const webDev = process.env.NODE_ENV !== "production" && ["http:", "https:"].includes(url.protocol) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.pathname === "/google-auth";
  const webProduction = url.protocol === "https:" && url.origin === mobileGoogleOrigin() && url.pathname === "/google-auth";
  const conversationId = url.searchParams.get("conversationId");
  if ((!builtApp && !expoGo && !webDev && !webProduction) || url.username || url.password || url.hash ||
    !conversationId || !/^[a-zA-Z0-9_-]{1,191}$/.test(conversationId) ||
    [...url.searchParams.keys()].some(key => key !== "conversationId")) {
    throw new AppError("INVALID_INPUT", "Địa chỉ quay lại ứng dụng không hợp lệ.", 422);
  }
  return url.href;
}

export async function startMobileGoogleOAuth(sessionId: string, returnUri: string) {
  const redirectUri = new URL(MOBILE_GOOGLE_CALLBACK_PATH, mobileGoogleOrigin()).href;
  const validReturnUri = validateMobileGoogleReturnUri(returnUri);
  const credentials = await getGoogleOAuthCredentials();
  const state = generateOAuthState(), verifier = generatePkceVerifier();
  await prisma.mobileGoogleOAuthAttempt.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.mobileGoogleOAuthAttempt.create({ data: { id: hashState(state), sessionId,
    verifierEncrypted: encryptGoogleSecret(verifier), redirectUri, returnUri: validReturnUri,
    expiresAt: new Date(Date.now() + 10 * 60_000) } });
  return { authorizationUrl: buildGoogleAuthorizationUrl({ clientId: credentials.clientId, redirectUri,
    state, codeChallenge: createPkceChallenge(verifier), workspaceDomain: credentials.workspaceDomain }).href };
}

export async function finishMobileGoogleOAuth(input: { state: string; code: string | null; error: string | null }) {
  const attempt = await prisma.mobileGoogleOAuthAttempt.findUnique({ where: { id: hashState(input.state) },
    include: { session: { include: { user: { select: { id: true, active: true, deletedAt: true } } } } } });
  if (!attempt) return null;
  // Claim once, including expired/cancelled attempts; callback replay cannot link another account.
  const claimed = await prisma.mobileGoogleOAuthAttempt.deleteMany({ where: { id: attempt.id } });
  if (claimed.count !== 1) return null;
  const result = new URL(attempt.returnUri);
  let status = "connection_error";
  const { session } = attempt;
  if (attempt.expiresAt <= new Date()) status = "expired";
  else if (session.revokedAt || session.expiresAt <= new Date() || !session.user.active || session.user.deletedAt) status = "invalid_session";
  else if (input.error) status = "cancelled";
  else if (input.code) {
    try {
      const connected = await completeGoogleOAuthConnection({ userId: session.userId, code: input.code,
        codeVerifier: decryptGoogleSecret(attempt.verifierEncrypted), redirectUri: attempt.redirectUri,
        beforeStore: async () => {
          const active = await prisma.mobileSession.findFirst({ where: { id: session.id, revokedAt: null, expiresAt: { gt: new Date() },
            user: { active: true, deletedAt: null } }, select: { id: true } });
          if (!active) throw new AppError("MOBILE_GOOGLE_SESSION_ENDED", "Phiên đăng nhập đã kết thúc.", 401);
        } });
      await audit({ userId: session.userId, action: "google.oauth.connect", entityType: "GoogleOAuthConnection", entityId: session.userId,
        detail: JSON.stringify({ googleEmail: connected.googleEmail, source: "mobile" }) });
      status = "connected";
    } catch (error) {
      if (error instanceof AppError && error.code === "GOOGLE_OAUTH_RECONNECT_REQUIRED") status = "missing_permissions";
      if (error instanceof AppError && error.code === "MOBILE_GOOGLE_SESSION_ENDED") status = "invalid_session";
    }
  }
  result.searchParams.set("google", status);
  return result.href;
}
