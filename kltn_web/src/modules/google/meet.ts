import { prisma } from "@/lib/db";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { decryptGoogleSecret, encryptGoogleSecret } from "./crypto";
import { getGoogleOAuthCredentials } from "./settings";
import { GoogleMeetSpaceSchema, GoogleOAuthTokenResponseSchema } from "./validation";
import { requireGoogleMeetScope } from "./scopes";

const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_MEET_SPACES_ENDPOINT = "https://meet.googleapis.com/v2/spaces";
const GooglePermissionErrorSchema = z.object({ error: z.object({
  details: z.array(z.object({ reason: z.string().optional() })).optional(),
  errors: z.array(z.object({ reason: z.string().optional() })).optional(),
}) });

async function refreshAccessToken(userId: string, refreshTokenEncrypted: string, signal?: AbortSignal) {
  const credentials = await getGoogleOAuthCredentials();
  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: decryptGoogleSecret(refreshTokenEncrypted),
      grant_type: "refresh_token",
    }),
    cache: "no-store",
    ...(signal ? { signal } : {}),
  });
  const payload = await response.json().catch(() => null);
  const parsed = GoogleOAuthTokenResponseSchema.safeParse(payload);
  if (!response.ok || !parsed.success) {
    throw new AppError(
      "GOOGLE_OAUTH_RECONNECT_REQUIRED",
      "Quyền truy cập Google đã hết hiệu lực. Vui lòng kết nối lại tài khoản Google.",
      409,
    );
  }

  if (parsed.data.scope !== undefined) requireGoogleMeetScope(parsed.data.scope);
  const expiresAt = parsed.data.expires_in
    ? new Date(Date.now() + parsed.data.expires_in * 1000)
    : null;
  await prisma.googleOAuthConnection.update({
    where: { userId },
    data: {
      accessTokenEncrypted: encryptGoogleSecret(parsed.data.access_token),
      accessTokenExpiresAt: expiresAt,
      scope: parsed.data.scope,
      tokenType: parsed.data.token_type,
      ...(parsed.data.refresh_token
        ? { refreshTokenEncrypted: encryptGoogleSecret(parsed.data.refresh_token) }
        : {}),
    },
  });
  return parsed.data.access_token;
}

async function getAccessToken(userId: string, forceRefresh = false, signal?: AbortSignal) {
  const connection = await prisma.googleOAuthConnection.findUnique({
    where: { userId },
    select: {
      accessTokenEncrypted: true,
      refreshTokenEncrypted: true,
      accessTokenExpiresAt: true,
      scope: true,
    },
  });
  if (!connection) {
    throw new AppError(
      "GOOGLE_OAUTH_NOT_CONNECTED",
      "Bạn cần kết nối tài khoản Google trước khi tạo phòng Meet.",
      409,
    );
  }

  requireGoogleMeetScope(connection.scope);
  const expiresSoon = !connection.accessTokenExpiresAt
    || connection.accessTokenExpiresAt.getTime() <= Date.now() + 60_000;
  if (!forceRefresh && !expiresSoon) {
    return decryptGoogleSecret(connection.accessTokenEncrypted);
  }
  if (!connection.refreshTokenEncrypted) {
    throw new AppError(
      "GOOGLE_OAUTH_RECONNECT_REQUIRED",
      "Tài khoản Google thiếu quyền truy cập dài hạn. Vui lòng kết nối lại.",
      409,
    );
  }
  return refreshAccessToken(userId, connection.refreshTokenEncrypted, signal);
}

async function requestMeetSpace(accessToken: string, signal?: AbortSignal) {
  return fetch(GOOGLE_MEET_SPACES_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: "{}",
    cache: "no-store",
    ...(signal ? { signal } : {}),
  });
}

export async function createGoogleMeetSpace(userId: string, signal?: AbortSignal) {
  let response = await requestMeetSpace(await getAccessToken(userId, false, signal), signal);
  if (response.status === 401) {
    response = await requestMeetSpace(await getAccessToken(userId, true, signal), signal);
  }
  const payload = await response.json().catch(() => null);
  const permissionError = GooglePermissionErrorSchema.safeParse(payload);
  if (response.status === 403 && permissionError.success && (
    permissionError.data.error.details?.some(detail => detail.reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT") ||
    permissionError.data.error.errors?.some(error => error.reason === "insufficientPermissions")
  )) requireGoogleMeetScope(null);
  const parsed = GoogleMeetSpaceSchema.safeParse(payload);
  if (!response.ok || !parsed.success) {
    throw new AppError(
      "GOOGLE_MEET_CREATE_FAILED",
      "Không thể tạo phòng Google Meet. Vui lòng thử lại.",
      502,
    );
  }
  return parsed.data;
}
