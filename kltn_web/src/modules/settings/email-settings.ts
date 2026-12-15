"use server";

import { revalidatePath } from "next/cache";
import type { Role } from "@prisma/client";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sendTransactionalEmail, _resetResendClient } from "@/lib/email/resend";
import { verifySmtpConnection } from "@/lib/email/smtp";
import { hasEffectivePermission } from "@/lib/rbac";
import {
  DEFAULT_SMTP_SETTINGS,
  SaveEmailSettingsSchema,
  SaveSmtpSettingsSchema,
  parseStoredEmailConfig,
  type EmailRuntimeConfig,
  type PublicEmailSettings,
  type StoredEmailConfig,
} from "./email-config";
import {
  decryptEmailSecret,
  encryptEmailSecret,
  isEmailEncryptionConfigured,
  isEncryptedEmailSecret,
} from "./email-crypto";
import {
  DEFAULT_EMAIL_FROM_NAME,
  parseEmailSenderIdentity,
} from "./email-identity";

export type { PublicEmailSettings } from "./email-config";

const EMAIL_CONFIG_KEY = "system.email_config";
const EMAIL_CREDENTIAL_SECRET = "system.email_api_key";
const TestEmailSchema = z.string().trim().email("Địa chỉ email người nhận không hợp lệ.");

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;",
  })[character] ?? character);
}

async function getActiveSettingsUser() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Chưa đăng nhập.");

  const user = await prisma.user.findFirst({
    where: { id: session.user.id, active: true, deletedAt: null },
    select: { id: true, role: true },
  });
  if (!user) throw new Error("Tài khoản không tồn tại hoặc đã bị khóa.");
  return user;
}

async function canManageEmailSettings(userId: string, role: Role): Promise<boolean> {
  return role === "CEO" || hasEffectivePermission(userId, "settings.integrations", role);
}

async function requireEmailSettingsAccess(mode: "VIEW" | "MANAGE") {
  const user = await getActiveSettingsUser();
  const canManage = await canManageEmailSettings(user.id, user.role);
  const canView = canManage || await hasEffectivePermission(user.id, "settings.view", user.role);

  if ((mode === "MANAGE" && !canManage) || (mode === "VIEW" && !canView)) {
    throw new Error(
      mode === "MANAGE"
        ? "Bạn không có quyền thay đổi cấu hình tích hợp email."
        : "Bạn không có quyền xem cấu hình hệ thống.",
    );
  }

  return { userId: user.id, canManage };
}

async function readStoredEmailSettings() {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: [EMAIL_CONFIG_KEY, EMAIL_CREDENTIAL_SECRET] } },
    select: { key: true, value: true },
  });
  const values = new Map(rows.map((row) => [row.key, row.value]));
  return {
    config: parseStoredEmailConfig(values.get(EMAIL_CONFIG_KEY)),
    secret: values.get(EMAIL_CREDENTIAL_SECRET) ?? null,
  };
}

function getEnvironmentEmailConfig(): EmailRuntimeConfig | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const sender = parseEmailSenderIdentity(process.env.RESEND_FROM_EMAIL);
  if (!apiKey || !sender) return null;
  return { provider: "RESEND", apiKey, ...sender };
}

function buildRuntimeConfig(config: StoredEmailConfig, credential: string): EmailRuntimeConfig {
  if (config.provider === "SMTP") {
    return {
      provider: "SMTP",
      name: config.name,
      host: config.host,
      port: config.port,
      encryption: config.encryption,
      username: config.username,
      password: credential,
      fromEmail: config.fromEmail,
      fromName: config.fromName,
    };
  }

  return {
    provider: "RESEND",
    apiKey: credential,
    fromEmail: config.fromEmail,
    fromName: config.fromName,
  };
}

function buildPublicSettings(
  config: StoredEmailConfig,
  options: Pick<PublicEmailSettings, "configured" | "source" | "encryptionConfigured" | "canManage" | "hasLegacyPlaintextSecret">,
): PublicEmailSettings {
  return {
    ...options,
    provider: config.provider,
    fromEmail: config.fromEmail,
    fromName: config.fromName,
    credentialLastFour: config.credentialLastFour,
    smtp: config.provider === "SMTP"
      ? {
          name: config.name,
          authMethod: config.authMethod,
          host: config.host,
          port: config.port,
          encryption: config.encryption,
          username: config.username,
        }
      : DEFAULT_SMTP_SETTINGS,
  };
}

export async function getEmailRuntimeConfig(): Promise<EmailRuntimeConfig | null> {
  try {
    const stored = await readStoredEmailSettings();
    if (stored.config && stored.secret && isEncryptedEmailSecret(stored.secret)) {
      return buildRuntimeConfig(stored.config, decryptEmailSecret(stored.secret));
    }
  } catch {
    // Chỉ fallback sang cấu hình môi trường khi Database không dùng được.
  }
  return getEnvironmentEmailConfig();
}

export async function getEmailSettingsAction(): Promise<PublicEmailSettings> {
  const actor = await requireEmailSettingsAccess("VIEW");
  const encryptionConfigured = isEmailEncryptionConfigured();
  const stored = await readStoredEmailSettings();
  const hasLegacyPlaintextSecret = Boolean(
    stored.secret && !isEncryptedEmailSecret(stored.secret),
  );

  if (stored.config && stored.secret && !hasLegacyPlaintextSecret && encryptionConfigured) {
    try {
      decryptEmailSecret(stored.secret);
      return buildPublicSettings(stored.config, {
        configured: true,
        source: "DATABASE",
        encryptionConfigured,
        canManage: actor.canManage,
        hasLegacyPlaintextSecret: false,
      });
    } catch {
      // Không công bố lỗi giải mã ra giao diện.
    }
  }

  const environment = getEnvironmentEmailConfig();
  if (environment?.provider === "RESEND") {
    return {
      configured: true,
      provider: "RESEND",
      fromEmail: environment.fromEmail,
      fromName: environment.fromName,
      credentialLastFour: environment.apiKey.slice(-4),
      source: "ENVIRONMENT",
      encryptionConfigured,
      canManage: actor.canManage,
      hasLegacyPlaintextSecret,
      smtp: DEFAULT_SMTP_SETTINGS,
    };
  }

  const fallbackConfig: StoredEmailConfig = stored.config ?? {
    provider: "RESEND",
    fromEmail: "",
    fromName: DEFAULT_EMAIL_FROM_NAME,
    credentialLastFour: null,
  };
  return buildPublicSettings(fallbackConfig, {
    configured: false,
    source: "NONE",
    encryptionConfigured,
    canManage: actor.canManage,
    hasLegacyPlaintextSecret,
  });
}

export async function saveEmailSettingsAction(input: unknown) {
  try {
    const actor = await requireEmailSettingsAccess("MANAGE");
    const parsed = SaveEmailSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false as const, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ." };
    }
    if (!isEmailEncryptionConfigured()) {
      return {
        success: false as const,
        error: "Thiếu khóa mã hóa EMAIL_SETTINGS_ENCRYPTION_KEY.",
      };
    }

    const current = await readStoredEmailSettings();
    const suppliedCredential = parsed.data.provider === "RESEND"
      ? parsed.data.apiKey
      : parsed.data.password;
    const canReuseCredential = Boolean(
      current.config?.provider === parsed.data.provider
      && current.secret
      && isEncryptedEmailSecret(current.secret),
    );
    if (!suppliedCredential && !canReuseCredential) {
      return {
        success: false as const,
        error: parsed.data.provider === "SMTP"
          ? "Vui lòng nhập Password SMTP."
          : "Vui lòng nhập Resend API Key.",
      };
    }

    const credentialLastFour = suppliedCredential
      ? suppliedCredential.slice(-4)
      : current.config?.credentialLastFour ?? null;
    const config: StoredEmailConfig = parsed.data.provider === "SMTP"
      ? {
          provider: "SMTP",
          name: parsed.data.name,
          authMethod: "USERNAME",
          host: parsed.data.host,
          port: parsed.data.port,
          encryption: parsed.data.encryption,
          username: parsed.data.username,
          fromEmail: parsed.data.fromEmail,
          fromName: parsed.data.fromName || DEFAULT_EMAIL_FROM_NAME,
          credentialLastFour,
        }
      : {
          provider: "RESEND",
          fromEmail: parsed.data.fromEmail,
          fromName: parsed.data.fromName || DEFAULT_EMAIL_FROM_NAME,
          credentialLastFour,
        };

    await prisma.$transaction(async (tx) => {
      await tx.systemSetting.upsert({
        where: { key: EMAIL_CONFIG_KEY },
        create: { key: EMAIL_CONFIG_KEY, value: JSON.stringify(config) },
        update: { value: JSON.stringify(config) },
      });

      if (suppliedCredential) {
        const encryptedCredential = encryptEmailSecret(suppliedCredential);
        await tx.systemSetting.upsert({
          where: { key: EMAIL_CREDENTIAL_SECRET },
          create: { key: EMAIL_CREDENTIAL_SECRET, value: encryptedCredential },
          update: { value: encryptedCredential },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: "settings.email.updated",
          entityType: "SystemSetting",
          entityId: EMAIL_CONFIG_KEY,
          detail: `Cập nhật gateway email ${config.provider}: ${config.fromEmail}`,
        },
      });
    });

    _resetResendClient();
    revalidatePath("/settings/email");
    return {
      success: true as const,
      message: `Đã lưu cấu hình ${config.provider === "SMTP" ? "SMTP" : "Resend"}.`,
      data: buildPublicSettings(config, {
        configured: true,
        source: "DATABASE",
        encryptionConfigured: true,
        canManage: true,
        hasLegacyPlaintextSecret: false,
      }),
    };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Không thể lưu cấu hình email.",
    };
  }
}

export async function testSmtpConnectionAction(input: unknown) {
  try {
    const actor = await requireEmailSettingsAccess("MANAGE");
    const parsed = SaveSmtpSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false as const, error: parsed.error.issues[0]?.message || "Cấu hình SMTP không hợp lệ." };
    }

    const current = await readStoredEmailSettings();
    let password = parsed.data.password;
    if (!password && current.config?.provider === "SMTP" && current.secret && isEncryptedEmailSecret(current.secret)) {
      password = decryptEmailSecret(current.secret);
    }
    if (!password) {
      return { success: false as const, error: "Vui lòng nhập Password SMTP." };
    }

    await verifySmtpConnection({
      provider: "SMTP",
      name: parsed.data.name,
      host: parsed.data.host,
      port: parsed.data.port,
      encryption: parsed.data.encryption,
      username: parsed.data.username,
      password,
      fromEmail: parsed.data.fromEmail,
      fromName: parsed.data.fromName || DEFAULT_EMAIL_FROM_NAME,
    });

    await prisma.auditLog.create({
      data: {
        userId: actor.userId,
        action: "settings.email.connection_tested",
        entityType: "EmailGateway",
        detail: `Kiểm tra kết nối SMTP: ${parsed.data.host}:${parsed.data.port}`,
      },
    });
    return { success: true as const, message: "Kết nối SMTP thành công." };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Không thể kết nối máy chủ SMTP.",
    };
  }
}

export async function testSendEmailAction(input: unknown) {
  try {
    const actor = await requireEmailSettingsAccess("MANAGE");
    const parsed = TestEmailSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false as const, error: parsed.error.issues[0]?.message };
    }

    const runtimeConfig = await getEmailRuntimeConfig();
    if (!runtimeConfig) {
      return { success: false as const, error: "Hệ thống email chưa có cấu hình hợp lệ." };
    }

    const sentAt = new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date());
    const result = await sendTransactionalEmail({
      to: parsed.data,
      subject: "[KLTN ERP/CRM] Kiểm tra kết nối gửi Email",
      text: `Đây là email kiểm tra kết nối từ hệ thống KLTN ERP/CRM.\nThời gian: ${sentAt}`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e4e4e7; border-radius: 8px;">
          <h2 style="color: #16a34a; margin-top: 0;">Kết nối Email Thành Công!</h2>
          <p>Đây là email kiểm tra kết nối từ hệ thống <strong>KLTN ERP/CRM</strong>.</p>
          <p><strong>Người gửi:</strong> ${escapeHtml(runtimeConfig.fromName)} &lt;${escapeHtml(runtimeConfig.fromEmail)}&gt;</p>
          <p><strong>Thời gian:</strong> ${sentAt}</p>
        </div>
      `,
    });

    if (!result.sent) {
      return { success: false as const, error: result.reason || "Gửi email kiểm tra thất bại." };
    }

    await prisma.auditLog.create({
      data: {
        userId: actor.userId,
        action: "settings.email.tested",
        entityType: "EmailGateway",
        detail: `Gửi email kiểm tra đến: ${parsed.data}`,
      },
    });
    return { success: true as const, message: `Đã gửi email kiểm tra tới ${parsed.data}.` };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Không thể gửi email kiểm tra.",
    };
  }
}
