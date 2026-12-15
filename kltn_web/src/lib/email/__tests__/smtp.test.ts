import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { verify, sendMail, close, createTransport } = vi.hoisted(() => {
  const verifyMock = vi.fn();
  const sendMailMock = vi.fn();
  const closeMock = vi.fn();
  return {
    verify: verifyMock,
    sendMail: sendMailMock,
    close: closeMock,
    createTransport: vi.fn(() => ({
      verify: verifyMock,
      sendMail: sendMailMock,
      close: closeMock,
    })),
  };
});

vi.mock("nodemailer-smtp", () => ({
  default: { createTransport },
}));

import { sendSmtpEmail, verifySmtpConnection } from "../smtp";

const smtpConfig = {
  provider: "SMTP" as const,
  name: "Gmail",
  host: "smtp.gmail.com",
  port: 587,
  encryption: "STARTTLS" as const,
  username: "sender@example.com",
  password: "app-password",
  fromEmail: "sender@example.com",
  fromName: "KLTN",
};

describe("SMTP email gateway", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("xác thực Username qua STARTTLS", async () => {
    verify.mockResolvedValueOnce(true);

    await verifySmtpConnection(smtpConfig);

    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: "sender@example.com", pass: "app-password" },
    }));
    expect(verify).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("gửi email và trả về message id", async () => {
    sendMail.mockResolvedValueOnce({ messageId: "smtp-message-1" });

    const result = await sendSmtpEmail(smtpConfig, {
      to: ["recipient@example.com"],
      subject: "Kiểm tra SMTP",
      text: "Nội dung",
      html: "<p>Nội dung</p>",
    });

    expect(result).toEqual({ sent: true, providerMessageId: "smtp-message-1" });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: '"KLTN" <sender@example.com>',
      to: ["recipient@example.com"],
    }));
    expect(close).toHaveBeenCalledOnce();
  });
});
