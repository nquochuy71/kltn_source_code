import { z } from "zod";
import { DEFAULT_EMAIL_FROM_NAME, EmailAddressSchema } from "./email-identity";

export const EmailProviderSchema = z.enum(["RESEND", "SMTP"]);
export const SmtpEncryptionSchema = z.enum(["NONE", "STARTTLS", "SSL_TLS"]);

export type EmailProvider = z.infer<typeof EmailProviderSchema>;
export type SmtpEncryption = z.infer<typeof SmtpEncryptionSchema>;
export type EmailConfigSource = "DATABASE" | "ENVIRONMENT" | "NONE";

const OptionalSecretSchema = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(1, "Thông tin xác thực không hợp lệ").optional(),
);

const OptionalResendApiKeySchema = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string()
    .trim()
    .min(8, "Resend API Key không hợp lệ")
    .startsWith("re_", "Resend API Key phải bắt đầu bằng re_")
    .optional(),
);

const SmtpHostSchema = z.string()
  .trim()
  .min(1, "Vui lòng nhập SMTP Server")
  .max(253, "SMTP Server tối đa 253 ký tự")
  .regex(/^[a-zA-Z0-9.-]+$/, "SMTP Server không đúng định dạng");

export const ResendStoredConfigSchema = z.object({
  provider: z.literal("RESEND").default("RESEND"),
  fromEmail: EmailAddressSchema,
  fromName: z.string().trim().max(100).default(DEFAULT_EMAIL_FROM_NAME),
  credentialLastFour: z.string().length(4).nullable().optional(),
  apiKeyLastFour: z.string().length(4).nullable().optional(),
}).transform((value) => ({
  provider: value.provider,
  fromEmail: value.fromEmail,
  fromName: value.fromName,
  credentialLastFour: value.credentialLastFour ?? value.apiKeyLastFour ?? null,
}));

export const SmtpStoredConfigSchema = z.object({
  provider: z.literal("SMTP"),
  name: z.string().trim().min(1).max(100),
  authMethod: z.literal("USERNAME").default("USERNAME"),
  host: SmtpHostSchema,
  port: z.number().int().min(1).max(65535),
  encryption: SmtpEncryptionSchema,
  username: z.string().trim().min(1).max(255),
  fromEmail: EmailAddressSchema,
  fromName: z.string().trim().max(100).default(DEFAULT_EMAIL_FROM_NAME),
  credentialLastFour: z.string().length(4).nullable().default(null),
});

export const StoredEmailConfigSchema = z.union([
  ResendStoredConfigSchema,
  SmtpStoredConfigSchema,
]);

export const SaveResendSettingsSchema = z.object({
  provider: z.literal("RESEND"),
  apiKey: OptionalResendApiKeySchema,
  fromEmail: EmailAddressSchema,
  fromName: z.string().trim().max(100, "Tên người gửi tối đa 100 ký tự").default(DEFAULT_EMAIL_FROM_NAME),
}).strict();

export const SaveSmtpSettingsSchema = z.object({
  provider: z.literal("SMTP"),
  name: z.string().trim().min(1, "Vui lòng nhập tên cấu hình").max(100),
  authMethod: z.literal("USERNAME"),
  host: SmtpHostSchema,
  port: z.coerce.number().int().min(1, "SMTP Port không hợp lệ").max(65535, "SMTP Port không hợp lệ"),
  encryption: SmtpEncryptionSchema,
  username: z.string().trim().min(1, "Vui lòng nhập Username").max(255),
  password: OptionalSecretSchema,
  fromEmail: EmailAddressSchema,
  fromName: z.string().trim().max(100, "Tên người gửi tối đa 100 ký tự").default(DEFAULT_EMAIL_FROM_NAME),
}).strict();

export const SaveEmailSettingsSchema = z.discriminatedUnion("provider", [
  SaveResendSettingsSchema,
  SaveSmtpSettingsSchema,
]);

export type StoredEmailConfig = z.infer<typeof StoredEmailConfigSchema>;
export type SaveSmtpSettingsInput = z.infer<typeof SaveSmtpSettingsSchema>;

export type PublicEmailSettings = {
  configured: boolean;
  provider: EmailProvider;
  fromEmail: string;
  fromName: string;
  credentialLastFour: string | null;
  source: EmailConfigSource;
  encryptionConfigured: boolean;
  canManage: boolean;
  hasLegacyPlaintextSecret: boolean;
  smtp: {
    name: string;
    authMethod: "USERNAME";
    host: string;
    port: number;
    encryption: SmtpEncryption;
    username: string;
  };
};

export type EmailRuntimeConfig =
  | {
      provider: "RESEND";
      apiKey: string;
      fromEmail: string;
      fromName: string;
    }
  | {
      provider: "SMTP";
      name: string;
      host: string;
      port: number;
      encryption: SmtpEncryption;
      username: string;
      password: string;
      fromEmail: string;
      fromName: string;
    };

export const DEFAULT_SMTP_SETTINGS: PublicEmailSettings["smtp"] = {
  name: "Máy chủ SMTP",
  authMethod: "USERNAME",
  host: "smtp.gmail.com",
  port: 587,
  encryption: "STARTTLS",
  username: "",
};

export function parseStoredEmailConfig(value?: string): StoredEmailConfig | null {
  if (!value) return null;
  try {
    const parsed = StoredEmailConfigSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
