import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { decryptGoogleSecret, encryptGoogleSecret } from "./crypto";
import type { GoogleOAuthTokenResponse, SaveGoogleOAuthSettingsInput } from "./validation";

const GOOGLE_CONFIG_KEY = "google.oauth.config";
const GOOGLE_CLIENT_SECRET_KEY = "google.oauth.client_secret";

type StoredGoogleOAuthConfig = {
  projectId: string;
  workspaceDomain: string;
  clientId: string;
  clientSecretLastFour: string | null;
};

export type PublicGoogleOAuthSettings = StoredGoogleOAuthConfig & {
  configured: boolean;
  encryptionConfigured: boolean;
};

export type GoogleConnectionSummary = {
  connected: boolean;
  googleEmail: string | null;
};

function parseStoredConfig(value?: string): StoredGoogleOAuthConfig {
  if (!value) {
    return { projectId: "", workspaceDomain: "", clientId: "", clientSecretLastFour: null };
  }

  try {
    const parsed = JSON.parse(value) as Partial<StoredGoogleOAuthConfig>;
    return {
      projectId: parsed.projectId?.trim() ?? "",
      workspaceDomain: parsed.workspaceDomain?.trim() ?? "",
      clientId: parsed.clientId?.trim() ?? "",
      clientSecretLastFour: parsed.clientSecretLastFour ?? null,
    };
  } catch {
    return { projectId: "", workspaceDomain: "", clientId: "", clientSecretLastFour: null };
  }
}

export async function getGoogleOAuthSettings(): Promise<PublicGoogleOAuthSettings> {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: [GOOGLE_CONFIG_KEY, GOOGLE_CLIENT_SECRET_KEY] } },
    select: { key: true, value: true },
  });
  const values = new Map(rows.map((row) => [row.key, row.value]));
  const config = parseStoredConfig(values.get(GOOGLE_CONFIG_KEY));
  const secretConfigured = values.has(GOOGLE_CLIENT_SECRET_KEY);

  return {
    ...config,
    configured: Boolean(config.clientId && secretConfigured),
    encryptionConfigured: Boolean(process.env.GOOGLE_OAUTH_ENCRYPTION_KEY),
  };
}

export async function saveGoogleOAuthSettings(input: SaveGoogleOAuthSettingsInput) {
  const current = await getGoogleOAuthSettings();
  if (!input.clientSecret && !current.configured) {
    throw new AppError(
      "GOOGLE_CLIENT_SECRET_REQUIRED",
      "Vui lòng nhập OAuth Client Secret khi cấu hình lần đầu.",
      422,
    );
  }

  const storedConfig: StoredGoogleOAuthConfig = {
    projectId: input.projectId,
    workspaceDomain: input.workspaceDomain,
    clientId: input.clientId,
    clientSecretLastFour: input.clientSecret
      ? input.clientSecret.slice(-4)
      : current.clientSecretLastFour,
  };

  await prisma.$transaction(async (tx) => {
    await tx.systemSetting.upsert({
      where: { key: GOOGLE_CONFIG_KEY },
      create: { key: GOOGLE_CONFIG_KEY, value: JSON.stringify(storedConfig) },
      update: { value: JSON.stringify(storedConfig) },
    });

    if (input.clientSecret) {
      const encrypted = encryptGoogleSecret(input.clientSecret);
      await tx.systemSetting.upsert({
        where: { key: GOOGLE_CLIENT_SECRET_KEY },
        create: { key: GOOGLE_CLIENT_SECRET_KEY, value: encrypted },
        update: { value: encrypted },
      });
    }
  });

  return getGoogleOAuthSettings();
}

export async function getGoogleOAuthCredentials() {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: [GOOGLE_CONFIG_KEY, GOOGLE_CLIENT_SECRET_KEY] } },
    select: { key: true, value: true },
  });
  const values = new Map(rows.map((row) => [row.key, row.value]));
  const config = parseStoredConfig(values.get(GOOGLE_CONFIG_KEY));
  const encryptedSecret = values.get(GOOGLE_CLIENT_SECRET_KEY);
  if (!config.clientId || !encryptedSecret) {
    throw new AppError(
      "GOOGLE_OAUTH_NOT_CONFIGURED",
      "Quản trị viên chưa cấu hình Google OAuth.",
      409,
    );
  }

  return {
    clientId: config.clientId,
    clientSecret: decryptGoogleSecret(encryptedSecret),
    workspaceDomain: config.workspaceDomain,
  };
}

export async function getGoogleConnectionSummary(userId: string): Promise<GoogleConnectionSummary> {
  const connection = await prisma.googleOAuthConnection.findUnique({
    where: { userId },
    select: { googleEmail: true },
  });
  return {
    connected: Boolean(connection),
    googleEmail: connection?.googleEmail ?? null,
  };
}

export async function storeGoogleOAuthConnection(
  userId: string,
  token: GoogleOAuthTokenResponse,
  googleEmail: string | null,
) {
  const existing = await prisma.googleOAuthConnection.findUnique({
    where: { userId },
    select: { refreshTokenEncrypted: true },
  });
  if (!token.refresh_token && !existing?.refreshTokenEncrypted) {
    throw new AppError(
      "GOOGLE_REFRESH_TOKEN_MISSING",
      "Google chưa cấp quyền truy cập dài hạn. Vui lòng kết nối lại và chấp thuận đầy đủ quyền.",
      409,
    );
  }

  const expiresAt = token.expires_in
    ? new Date(Date.now() + token.expires_in * 1000)
    : null;
  const refreshTokenEncrypted = token.refresh_token
    ? encryptGoogleSecret(token.refresh_token)
    : existing?.refreshTokenEncrypted ?? null;

  await prisma.googleOAuthConnection.upsert({
    where: { userId },
    create: {
      userId,
      googleEmail,
      accessTokenEncrypted: encryptGoogleSecret(token.access_token),
      refreshTokenEncrypted,
      accessTokenExpiresAt: expiresAt,
      scope: token.scope,
      tokenType: token.token_type,
    },
    update: {
      googleEmail,
      accessTokenEncrypted: encryptGoogleSecret(token.access_token),
      refreshTokenEncrypted,
      accessTokenExpiresAt: expiresAt,
      scope: token.scope,
      tokenType: token.token_type,
    },
  });
}

export async function disconnectGoogleOAuth(userId: string) {
  await prisma.googleOAuthConnection.deleteMany({ where: { userId } });
}
