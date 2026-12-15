import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseEmailSenderIdentity } from "../email-identity";
import {
  SaveSmtpSettingsSchema,
  parseStoredEmailConfig,
} from "../email-config";

describe("Email settings", () => {
  it("đọc đúng địa chỉ email thuần từ biến môi trường", () => {
    expect(parseEmailSenderIdentity("onboarding@resend.dev")).toEqual({
      fromEmail: "onboarding@resend.dev",
      fromName: "Dịch vụ Kế toán Thuế",
    });
  });

  it("tách tên hiển thị khỏi định dạng Name <email>", () => {
    expect(parseEmailSenderIdentity("KLTN <onboarding@resend.dev>")).toEqual({
      fromEmail: "onboarding@resend.dev",
      fromName: "KLTN",
    });
  });

  it("từ chối địa chỉ người gửi không hợp lệ", () => {
    expect(parseEmailSenderIdentity("KLTN <email-sai>")).toBeNull();
  });

  it("đọc được cấu hình Resend cũ dùng apiKeyLastFour", () => {
    expect(parseStoredEmailConfig(JSON.stringify({
      provider: "RESEND",
      fromEmail: "no-reply@example.com",
      fromName: "KLTN",
      apiKeyLastFour: "1234",
    }))).toMatchObject({
      provider: "RESEND",
      credentialLastFour: "1234",
    });
  });

  it("xác thực cấu hình SMTP Username hợp lệ", () => {
    const parsed = SaveSmtpSettingsSchema.safeParse({
      provider: "SMTP",
      name: "Gmail doanh nghiệp",
      authMethod: "USERNAME",
      host: "smtp.gmail.com",
      port: 587,
      encryption: "STARTTLS",
      username: "sender@example.com",
      password: "app-password",
      fromEmail: "sender@example.com",
      fromName: "KLTN",
    });

    expect(parsed.success).toBe(true);
  });

  it("từ chối SMTP Server chứa giao thức URL", () => {
    const parsed = SaveSmtpSettingsSchema.safeParse({
      provider: "SMTP",
      name: "SMTP sai",
      authMethod: "USERNAME",
      host: "https://smtp.gmail.com",
      port: 587,
      encryption: "STARTTLS",
      username: "sender@example.com",
      password: "app-password",
      fromEmail: "sender@example.com",
      fromName: "KLTN",
    });

    expect(parsed.success).toBe(false);
  });
});
