import "server-only";
import nodemailer from "nodemailer-smtp";
import type { SendEmailInput, SendEmailResult } from "./resend";
import type { EmailRuntimeConfig } from "@/modules/settings/email-config";

type SmtpRuntimeConfig = Extract<EmailRuntimeConfig, { provider: "SMTP" }>;

function createSmtpTransport(config: SmtpRuntimeConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.encryption === "SSL_TLS",
    requireTLS: config.encryption === "STARTTLS",
    ignoreTLS: config.encryption === "NONE",
    auth: {
      user: config.username,
      pass: config.password,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
    tls: config.encryption === "NONE" ? undefined : { minVersion: "TLSv1.2" },
  });
}

export async function verifySmtpConnection(config: SmtpRuntimeConfig): Promise<void> {
  const transport = createSmtpTransport(config);
  try {
    await transport.verify();
  } finally {
    transport.close();
  }
}

export async function sendSmtpEmail(
  config: SmtpRuntimeConfig,
  input: SendEmailInput & {
    to: string[];
    replyTo?: string[];
    cc?: string[];
    bcc?: string[];
  },
): Promise<SendEmailResult> {
  const transport = createSmtpTransport(config);
  const from = input.from || (config.fromName
    ? `"${config.fromName.replaceAll('"', '\\"')}" <${config.fromEmail}>`
    : config.fromEmail);

  try {
    const info = await transport.sendMail({
      from,
      to: input.to,
      replyTo: input.replyTo,
      cc: input.cc,
      bcc: input.bcc,
      subject: input.subject,
      text: input.text,
      html: input.html,
      attachments: input.attachments?.map((attachment) => ({
        filename: attachment.filename,
        content: attachment.content,
        contentType: attachment.contentType,
        cid: attachment.contentId,
      })),
      headers: input.idempotencyKey
        ? { "X-Idempotency-Key": input.idempotencyKey }
        : undefined,
    });

    return {
      sent: true,
      providerMessageId: info.messageId,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Không thể kết nối máy chủ SMTP";
    console.error("[SMTP Gateway] Send failed:", { message: reason });
    return {
      sent: false,
      errorCode: "PROVIDER_ERROR",
      reason,
    };
  } finally {
    transport.close();
  }
}
