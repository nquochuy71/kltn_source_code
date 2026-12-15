"use server";

import { audit } from "@/lib/audit";
import { AppError, toUserMessage, ValidationError } from "@/lib/errors";
import { requireGoogleConfigurator, requireActiveGoogleUser } from "./access";
import {
  disconnectGoogleOAuth,
  getGoogleConnectionSummary,
  getGoogleOAuthSettings,
  saveGoogleOAuthSettings,
  type GoogleConnectionSummary,
  type PublicGoogleOAuthSettings,
} from "./settings";
import { SaveGoogleOAuthSettingsSchema } from "./validation";

export type GoogleIntegrationOverview = {
  settings: PublicGoogleOAuthSettings;
  connection: GoogleConnectionSummary;
};

type GoogleSettingsResult =
  | { success: true; data: GoogleIntegrationOverview; message?: string }
  | { success: false; error: string };

export async function getGoogleIntegrationOverview(): Promise<GoogleIntegrationOverview> {
  const user = await requireGoogleConfigurator();
  const [settings, connection] = await Promise.all([
    getGoogleOAuthSettings(),
    getGoogleConnectionSummary(user.id),
  ]);
  return { settings, connection };
}

export async function saveGoogleOAuthSettingsAction(input: unknown): Promise<GoogleSettingsResult> {
  try {
    const user = await requireGoogleConfigurator();
    const parsed = SaveGoogleOAuthSettingsSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Cấu hình Google OAuth không hợp lệ.");
    }

    const settings = await saveGoogleOAuthSettings({
      ...parsed.data,
      clientSecret: parsed.data.clientSecret || undefined,
    });
    await audit({
      userId: user.id,
      action: "google.oauth.settings.update",
      entityType: "SystemSetting",
      entityId: "google.oauth.config",
      detail: JSON.stringify({
        projectId: settings.projectId,
        workspaceDomain: settings.workspaceDomain || null,
        clientIdUpdated: true,
        clientSecretUpdated: Boolean(parsed.data.clientSecret),
      }),
    });

    return {
      success: true,
      data: { settings, connection: await getGoogleConnectionSummary(user.id) },
      message: "Đã lưu cấu hình Google OAuth.",
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof AppError ? error.userMessage : toUserMessage(error),
    };
  }
}

export async function disconnectGoogleOAuthAction(): Promise<GoogleSettingsResult> {
  try {
    const user = await requireActiveGoogleUser();
    await disconnectGoogleOAuth(user.id);
    await audit({
      userId: user.id,
      action: "google.oauth.disconnect",
      entityType: "GoogleOAuthConnection",
      entityId: user.id,
    });
    return {
      success: true,
      data: {
        settings: await getGoogleOAuthSettings(),
        connection: { connected: false, googleEmail: null },
      },
      message: "Đã ngắt kết nối tài khoản Google.",
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof AppError ? error.userMessage : toUserMessage(error),
    };
  }
}
