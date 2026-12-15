import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "@/lib/errors";
import { getGoogleOAuthCredentials, storeGoogleOAuthConnection } from "./settings";
import { GOOGLE_MEET_CREATE_SCOPE, requireGoogleMeetScope } from "./scopes";
import {
  GoogleOAuthTokenResponseSchema,
  GoogleUserInfoSchema,
  type GoogleOAuthTokenResponse,
} from "./validation";

export const GOOGLE_OAUTH_STATE_COOKIE = "google_oauth_state";
export const GOOGLE_OAUTH_VERIFIER_COOKIE = "google_oauth_verifier";
export const GOOGLE_OAUTH_RETURN_TO_COOKIE = "google_oauth_return_to";
export const GOOGLE_OAUTH_USER_COOKIE = "google_oauth_user";
export const GOOGLE_OAUTH_COOKIE_MAX_AGE = 10 * 60;

const GOOGLE_AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";
const RETURN_PATH_BASE = "https://erp.invalid";
const DEFAULT_RETURN_PATH = "/messages";

export const GOOGLE_OAUTH_SCOPES = [
  "openid",
  "email",
  "profile",
  GOOGLE_MEET_CREATE_SCOPE,
];

export function generateOAuthState() {
  return randomBytes(32).toString("base64url");
}

export function generatePkceVerifier() {
  return randomBytes(48).toString("base64url");
}

export function createPkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function isValidOAuthState(expected: string | undefined, received: string | null) {
  if (!expected || !received) return false;
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(received);
  return expectedBuffer.length === receivedBuffer.length
    && timingSafeEqual(expectedBuffer, receivedBuffer);
}

export function normalizeReturnTo(value: string | null | undefined) {
  if (!value?.startsWith("/") || value.startsWith("//")) return DEFAULT_RETURN_PATH;
  const url = URL.parse(value, RETURN_PATH_BASE);
  if (url?.origin !== RETURN_PATH_BASE || url.pathname.startsWith("//")) return DEFAULT_RETURN_PATH;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function getGoogleOAuthResultPath(returnTo: string | undefined, status: string) {
  const url = new URL(normalizeReturnTo(returnTo), RETURN_PATH_BASE);
  url.searchParams.set("google", status);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function getGoogleOAuthRedirectUri(requestUrl?: string) {
  const configuredBaseUrl = process.env.APP_URL || process.env.NEXTAUTH_URL;
  const baseUrl = configuredBaseUrl || (requestUrl ? new URL(requestUrl).origin : null);
  if (!baseUrl) {
    throw new AppError("APP_URL_MISSING", "Thiếu APP_URL để tạo URI callback Google OAuth.", 500);
  }
  return new URL("/api/integrations/google/callback", baseUrl).toString();
}

export function buildGoogleAuthorizationUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  workspaceDomain?: string;
}) {
  const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_OAUTH_SCOPES.join(" "));
  url.searchParams.set("state", input.state);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.workspaceDomain) url.searchParams.set("hd", input.workspaceDomain);
  return url;
}

async function parseTokenResponse(response: Response): Promise<GoogleOAuthTokenResponse> {
  const payload = await response.json().catch(() => null);
  const parsed = GoogleOAuthTokenResponseSchema.safeParse(payload);
  if (!response.ok || !parsed.success) {
    throw new AppError(
      "GOOGLE_OAUTH_EXCHANGE_FAILED",
      "Không thể hoàn tất xác thực Google. Vui lòng thử kết nối lại.",
      502,
    );
  }
  return parsed.data;
}

export async function exchangeGoogleOAuthCode(input: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}) {
  const credentials = await getGoogleOAuthCredentials();
  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: input.code,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: input.redirectUri,
      grant_type: "authorization_code",
      code_verifier: input.codeVerifier,
    }),
    cache: "no-store",
  });
  return parseTokenResponse(response);
}

export async function fetchGoogleUserEmail(accessToken: string) {
  const response = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null);
  const parsed = GoogleUserInfoSchema.safeParse(payload);
  return response.ok && parsed.success ? parsed.data.email ?? null : null;
}

export async function completeGoogleOAuthConnection(input: {
  userId: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  beforeStore?: () => Promise<void>;
}) {
  const token = await exchangeGoogleOAuthCode(input);
  requireGoogleMeetScope(token.scope);
  const googleEmail = await fetchGoogleUserEmail(token.access_token);
  await input.beforeStore?.();
  await storeGoogleOAuthConnection(input.userId, token, googleEmail);
  return { googleEmail };
}
