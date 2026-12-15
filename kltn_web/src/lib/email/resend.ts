import "server-only";
import { Resend } from "resend";
import { z } from "zod";
import { sendSmtpEmail } from "./smtp";
import type { EmailRuntimeConfig } from "@/modules/settings/email-config";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * KLTN ERP/CRM — RESEND TRANSACTIONAL EMAIL GATEWAY (KLTN-NOTI-002)
 * ═══════════════════════════════════════════════════════════════════════════
 * Điểm tích hợp duy nhất với Resend API cho toàn bộ hệ thống.
 * - Chặn import từ Client Component qua "server-only".
 * - Lazy initialization Resend client (Singleton).
 * - Validation nghiêm ngặt qua Zod (format email, kích thước attachment, subject).
 * - Xử lý lỗi an toàn không làm gián đoạn transaction nghiệp vụ chính.
 * - Hỗ trợ Idempotency-Key và bảo mật secret tuyệt đối.
 * ═══════════════════════════════════════════════════════════════════════════
 */

// ─── TYPES & INTERFACES ──────────────────────────────────────────────────────

export type EmailAttachment = {
  filename: string;
  content: Buffer | string;
  contentType?: string;
  contentId?: string; // Hỗ trợ nhúng ảnh inline qua CID (ví dụ chữ ký <img src="cid:logo">)
};

export type SendEmailInput = {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  from?: string; // Mặc định lấy từ RESEND_FROM_EMAIL
  replyTo?: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  attachments?: EmailAttachment[];
  idempotencyKey?: string;
  tags?: Array<{ name: string; value: string }>;
};

export type SendEmailErrorCode =
  | "EMAIL_NOT_CONFIGURED"
  | "VALIDATION_ERROR"
  | "PROVIDER_ERROR"
  | "INTERNAL_ERROR";

export type SendEmailResult = {
  sent: boolean;
  providerMessageId?: string;
  reason?: string;
  errorCode?: SendEmailErrorCode;
};

// ─── ZOD SCHEMAS & CONSTRAINTS ───────────────────────────────────────────────

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB per file
const MAX_TOTAL_ATTACHMENTS_BYTES = 10 * 1024 * 1024; // 10 MB total
const MAX_RECIPIENTS = 50;

const SingleEmailSchema = z.string().trim().email("Địa chỉ email không đúng định dạng");

const RecipientListSchema = z
  .union([SingleEmailSchema, z.array(SingleEmailSchema).min(1, "Phải có ít nhất 1 người nhận")])
  .transform((val) => (Array.isArray(val) ? val : [val]))
  .refine((arr) => arr.length <= MAX_RECIPIENTS, {
    message: `Không được gửi quá ${MAX_RECIPIENTS} người nhận trong một lần gọi`,
  });

const OptionalRecipientListSchema = z
  .union([SingleEmailSchema, z.array(SingleEmailSchema)])
  .optional()
  .transform((val) => {
    if (!val) return undefined;
    const arr = Array.isArray(val) ? val : [val];
    return arr.length > 0 ? arr : undefined;
  });

const AttachmentSchema = z.object({
  filename: z.string().trim().min(1, "Tên file đính kèm không được để trống"),
  content: z.union([z.instanceof(Buffer), z.string()]),
  contentType: z.string().optional(),
  contentId: z.string().optional(),
});

export const SendEmailInputSchema = z
  .object({
    to: RecipientListSchema,
    subject: z
      .string()
      .trim()
      .min(1, "Tiêu đề email (subject) không được để trống")
      .max(255, "Tiêu đề email tối đa 255 ký tự"),
    html: z.string().min(1, "Nội dung HTML email không được để trống"),
    text: z.string().min(1, "Nội dung Text email không được để trống"),
    from: z.string().trim().min(1).optional(),
    replyTo: OptionalRecipientListSchema,
    cc: OptionalRecipientListSchema,
    bcc: OptionalRecipientListSchema,
    attachments: z.array(AttachmentSchema).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
    tags: z
      .array(
        z.object({
          name: z.string().trim().min(1),
          value: z.string().trim().min(1),
        })
      )
      .optional(),
  })
  .refine(
    (data) => {
      if (!data.attachments || data.attachments.length === 0) return true;

      let totalSize = 0;
      for (const att of data.attachments) {
        const size =
          att.content instanceof Buffer
            ? att.content.length
            : Buffer.byteLength(att.content, "utf-8");

        if (size > MAX_ATTACHMENT_BYTES) {
          return false;
        }
        totalSize += size;
      }
      return totalSize <= MAX_TOTAL_ATTACHMENTS_BYTES;
    },
    {
      message: `File đính kèm vượt quá giới hạn cho phép (Tối đa 5MB/file và 10MB tổng dung lượng)`,
      path: ["attachments"],
    }
  );

// ─── CLIENT CACHING & CONFIGURATION HELPER ───────────────────────────────────

let cachedClient: Resend | null | undefined = undefined;

/**
 * Kiểm tra xem môi trường đã được cấu hình đủ Resend API Key và From Email hay chưa.
 */
export function isEmailConfigured(): boolean {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  return Boolean(key && key.length > 0 && from && from.length > 0);
}

/**
 * Khởi tạo Resend client theo Singleton pattern trong Node process.
 * Chỉ khởi tạo khi thật sự cần và có RESEND_API_KEY.
 */
export function getResendClient(): Resend | null {
  if (cachedClient !== undefined) return cachedClient;

  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) {
    cachedClient = null;
    return null;
  }

  cachedClient = new Resend(key);
  return cachedClient;
}

/**
 * Reset cache client (chỉ sử dụng cho testing hoặc reload config)
 */
export function _resetResendClient(): void {
  cachedClient = undefined;
}

/**
 * Lấy base URL công khai của ứng dụng (dùng tạo liên kết trong email giao dịch)
 */
export function getAppUrl(path = ""): string {
  const base =
    process.env.APP_URL?.trim() ||
    process.env.NEXTAUTH_URL?.trim() ||
    "http://localhost:3000";

  const cleanBase = base.replace(/\/+$/, "");
  const cleanPath = path ? (path.startsWith("/") ? path : `/${path}`) : "";
  return `${cleanBase}${cleanPath}`;
}

// ─── MAIN TRANSACTIONAL SEND FUNCTION ────────────────────────────────────────

/**
 * Gửi email giao dịch an toàn qua Resend Gateway.
 *
 * @param rawInput Thông tin email gồm to, subject, html, text, attachments, idempotencyKey...
 * @returns SendEmailResult với trạng thái sent, providerMessageId hoặc mã lỗi chuẩn hóa.
 */
export async function sendTransactionalEmail(
  rawInput: SendEmailInput
): Promise<SendEmailResult> {
  // 1. Lấy cấu hình runtime (ưu tiên từ DB SystemSetting, fallback sang process.env)
  let runtimeApiKey = process.env.RESEND_API_KEY?.trim();
  let defaultFrom = process.env.RESEND_FROM_EMAIL?.trim();
  let smtpConfig: Extract<EmailRuntimeConfig, { provider: "SMTP" }> | null = null;

  try {
    const { getEmailRuntimeConfig } = await import("@/modules/settings/email-settings");
    const runtimeConfig = await getEmailRuntimeConfig();
    if (runtimeConfig?.provider === "SMTP") {
      smtpConfig = runtimeConfig;
    } else if (runtimeConfig?.provider === "RESEND") {
      runtimeApiKey = runtimeConfig.apiKey;
      defaultFrom = runtimeConfig.fromName
        ? `${runtimeConfig.fromName} <${runtimeConfig.fromEmail}>`
        : runtimeConfig.fromEmail;
    }
  } catch {
    // DB không khả dụng, giữ fallback từ process.env
  }

  if (!smtpConfig && (!runtimeApiKey || (!defaultFrom && !rawInput.from))) {
    return {
      sent: false,
      errorCode: "EMAIL_NOT_CONFIGURED",
      reason: "Hệ thống email chưa được cấu hình (thiếu API Key hoặc Email người gửi)",
    };
  }

  // 2. Validate đầu vào qua Zod
  const parsed = SendEmailInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const errorMsg = parsed.error.issues[0]?.message ?? "Dữ liệu email không hợp lệ";
    return {
      sent: false,
      errorCode: "VALIDATION_ERROR",
      reason: errorMsg,
    };
  }

  const validData = parsed.data;

  if (smtpConfig) {
    return sendSmtpEmail(smtpConfig, validData);
  }

  // 3. Khởi tạo Resend Client với API key hợp lệ
  const client = new Resend(runtimeApiKey);

  // 4. Chuẩn bị payload Resend
  const fromAddress = validData.from || defaultFrom!;

  const payload: Parameters<typeof client.emails.send>[0] = {
    from: fromAddress,
    to: validData.to,
    subject: validData.subject,
    html: validData.html,
    text: validData.text,
  };

  if (validData.replyTo && validData.replyTo.length > 0) {
    payload.replyTo = validData.replyTo;
  }

  if (validData.cc && validData.cc.length > 0) {
    payload.cc = validData.cc;
  }

  if (validData.bcc && validData.bcc.length > 0) {
    payload.bcc = validData.bcc;
  }

  if (validData.tags && validData.tags.length > 0) {
    payload.tags = validData.tags;
  }

  if (validData.attachments && validData.attachments.length > 0) {
    payload.attachments = validData.attachments.map((att) => ({
      filename: att.filename,
      content: att.content,
      contentType: att.contentType,
      contentId: att.contentId,
    }));
  }

  // 5. Chuẩn bị options (Idempotency Key & Headers)
  const options: { headers?: Record<string, string> } = {};
  if (validData.idempotencyKey) {
    options.headers = {
      "Idempotency-Key": validData.idempotencyKey,
    };
  }

  // 6. Thực hiện gửi qua Resend SDK
  try {
    const { data, error } = await client.emails.send(payload, options);

    if (error) {
      // Ghi log lỗi có kiểm soát, KHÔNG in API key hoặc body nhạy cảm
      console.error("[Resend Gateway] Provider returned error:", {
        name: error.name,
        message: error.message,
      });

      return {
        sent: false,
        errorCode: "PROVIDER_ERROR",
        reason: error.message || "Nhà cung cấp Resend từ chối gửi email",
      };
    }

    return {
      sent: true,
      providerMessageId: data?.id,
    };
  } catch (error) {
    // Bắt mọi lỗi runtime / network / timeout
    const errorMessage =
      error instanceof Error ? error.message : "Lỗi không xác định khi kết nối với Resend";

    console.error("[Resend Gateway] Unexpected exception during send:", {
      message: errorMessage,
    });

    return {
      sent: false,
      errorCode: "PROVIDER_ERROR",
      reason: errorMessage,
    };
  }
}
