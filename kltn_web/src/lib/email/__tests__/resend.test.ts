import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock "server-only" để Vitest có thể chạy trong môi trường Node testing
vi.mock("server-only", () => ({}));

// Mock module "resend"
const mockSend = vi.fn();
vi.mock("resend", () => {
  return {
    Resend: class MockResend {
      key: string;
      emails = {
        send: mockSend,
      };
      constructor(key?: string) {
        this.key = key || "";
      }
    },
  };
});

import {
  isEmailConfigured,
  sendTransactionalEmail,
  getAppUrl,
  _resetResendClient,
  type SendEmailInput,
} from "../resend";

describe("Resend Transactional Email Gateway", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    _resetResendClient();
  });

  afterEach(() => {
    process.env = originalEnv;
    _resetResendClient();
  });

  describe("1. Kiểm tra cấu hình môi trường (isEmailConfigured)", () => {
    it("trả về false khi thiếu RESEND_API_KEY", () => {
      delete process.env.RESEND_API_KEY;
      process.env.RESEND_FROM_EMAIL = "KLTN <no-reply@kltn.vn>";

      expect(isEmailConfigured()).toBe(false);
    });

    it("trả về false khi thiếu RESEND_FROM_EMAIL", () => {
      process.env.RESEND_API_KEY = "re_test_123456";
      delete process.env.RESEND_FROM_EMAIL;

      expect(isEmailConfigured()).toBe(false);
    });

    it("trả về false khi RESEND_API_KEY chỉ chứa khoảng trắng", () => {
      process.env.RESEND_API_KEY = "   ";
      process.env.RESEND_FROM_EMAIL = "KLTN <no-reply@kltn.vn>";

      expect(isEmailConfigured()).toBe(false);
    });

    it("trả về true khi cả hai biến đều có giá trị hợp lệ", () => {
      process.env.RESEND_API_KEY = "re_test_valid_key";
      process.env.RESEND_FROM_EMAIL = "KLTN <no-reply@kltn.vn>";

      expect(isEmailConfigured()).toBe(true);
    });
  });

  describe("2. Xử lý khi chưa cấu hình email", () => {
    it("trả về EMAIL_NOT_CONFIGURED và không gọi Resend SDK", async () => {
      delete process.env.RESEND_API_KEY;
      process.env.RESEND_FROM_EMAIL = "KLTN <no-reply@kltn.vn>";

      const result = await sendTransactionalEmail({
        to: "user@example.com",
        subject: "Tiêu đề thử nghiệm",
        html: "<p>Nội dung HTML</p>",
        text: "Nội dung Text",
      });

      expect(result.sent).toBe(false);
      expect(result.errorCode).toBe("EMAIL_NOT_CONFIGURED");
      expect(result.reason).toContain("chưa được cấu hình");
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe("3. Kiểm tra Validation đầu vào (VALIDATION_ERROR)", () => {
    beforeEach(() => {
      process.env.RESEND_API_KEY = "re_test_123456";
      process.env.RESEND_FROM_EMAIL = "KLTN <no-reply@kltn.vn>";
    });

    it("từ chối khi địa chỉ email người nhận không hợp lệ", async () => {
      const result = await sendTransactionalEmail({
        to: "email-sai-dinh-dang",
        subject: "Tiêu đề",
        html: "<p>HTML</p>",
        text: "Text",
      });

      expect(result.sent).toBe(false);
      expect(result.errorCode).toBe("VALIDATION_ERROR");
      expect(result.reason).toContain("không đúng định dạng");
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("từ chối khi tiêu đề (subject) để trống", async () => {
      const result = await sendTransactionalEmail({
        to: "user@example.com",
        subject: "   ",
        html: "<p>HTML</p>",
        text: "Text",
      });

      expect(result.sent).toBe(false);
      expect(result.errorCode).toBe("VALIDATION_ERROR");
      expect(result.reason).toContain("Tiêu đề email");
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("từ chối khi thiếu nội dung Text", async () => {
      const result = await sendTransactionalEmail({
        to: "user@example.com",
        subject: "Tiêu đề",
        html: "<p>HTML</p>",
        text: "",
      });

      expect(result.sent).toBe(false);
      expect(result.errorCode).toBe("VALIDATION_ERROR");
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("từ chối khi số lượng người nhận vượt quá 50", async () => {
      const tooManyRecipients = Array.from({ length: 51 }, (_, i) => `user${i}@example.com`);
      const result = await sendTransactionalEmail({
        to: tooManyRecipients,
        subject: "Tiêu đề",
        html: "<p>HTML</p>",
        text: "Text",
      });

      expect(result.sent).toBe(false);
      expect(result.errorCode).toBe("VALIDATION_ERROR");
      expect(result.reason).toContain("Không được gửi quá 50 người nhận");
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("từ chối khi file đính kèm vượt quá 5MB", async () => {
      const bigContent = Buffer.alloc(6 * 1024 * 1024); // 6 MB
      const result = await sendTransactionalEmail({
        to: "user@example.com",
        subject: "Gửi file đính kèm",
        html: "<p>File lớn</p>",
        text: "File lớn",
        attachments: [
          {
            filename: "big-file.pdf",
            content: bigContent,
          },
        ],
      });

      expect(result.sent).toBe(false);
      expect(result.errorCode).toBe("VALIDATION_ERROR");
      expect(result.reason).toContain("File đính kèm vượt quá giới hạn");
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe("4. Gửi email thành công qua Resend SDK", () => {
    beforeEach(() => {
      process.env.RESEND_API_KEY = "re_test_valid_key";
      process.env.RESEND_FROM_EMAIL = "KLTN <no-reply@kltn.vn>";
    });

    it("gửi thành công và trả về providerMessageId", async () => {
      mockSend.mockResolvedValueOnce({
        data: { id: "msg_abc123xyz" },
        error: null,
      });

      const input: SendEmailInput = {
        to: "customer@example.com",
        subject: "Xác nhận đặt lịch hẹn thuế",
        html: "<h1>Kính chào quý khách</h1>",
        text: "Kính chào quý khách",
      };

      const result = await sendTransactionalEmail(input);

      expect(result.sent).toBe(true);
      expect(result.providerMessageId).toBe("msg_abc123xyz");
      expect(result.errorCode).toBeUndefined();

      expect(mockSend).toHaveBeenCalledWith(
        {
          from: "KLTN <no-reply@kltn.vn>",
          to: ["customer@example.com"],
          subject: "Xác nhận đặt lịch hẹn thuế",
          html: "<h1>Kính chào quý khách</h1>",
          text: "Kính chào quý khách",
        },
        {}
      );
    });

    it("truyền chính xác Idempotency-Key trong headers", async () => {
      mockSend.mockResolvedValueOnce({
        data: { id: "msg_idempotent_1" },
        error: null,
      });

      const result = await sendTransactionalEmail({
        to: "customer@example.com",
        subject: "Email kèm idempotency key",
        html: "<p>Nội dung</p>",
        text: "Nội dung",
        idempotencyKey: "idem_token_abc_999",
      });

      expect(result.sent).toBe(true);
      expect(mockSend).toHaveBeenCalledWith(
        expect.any(Object),
        {
          headers: {
            "Idempotency-Key": "idem_token_abc_999",
          },
        }
      );
    });

    it("hỗ trợ đầy đủ attachments và cc/bcc", async () => {
      mockSend.mockResolvedValueOnce({
        data: { id: "msg_with_att" },
        error: null,
      });

      const result = await sendTransactionalEmail({
        to: ["user1@example.com"],
        cc: ["manager@example.com"],
        subject: "Báo cáo công việc",
        html: "<p>Báo cáo đính kèm</p>",
        text: "Báo cáo đính kèm",
        attachments: [
          {
            filename: "report.pdf",
            content: "sample buffer string",
            contentType: "application/pdf",
          },
        ],
      });

      expect(result.sent).toBe(true);
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          cc: ["manager@example.com"],
          attachments: [
            {
              filename: "report.pdf",
              content: "sample buffer string",
              contentType: "application/pdf",
              contentId: undefined,
            },
          ],
        }),
        {}
      );
    });
  });

  describe("5. Xử lý lỗi từ Provider (PROVIDER_ERROR)", () => {
    beforeEach(() => {
      process.env.RESEND_API_KEY = "re_test_valid_key";
      process.env.RESEND_FROM_EMAIL = "KLTN <no-reply@kltn.vn>";
    });

    it("trả về PROVIDER_ERROR khi Resend trả error object", async () => {
      mockSend.mockResolvedValueOnce({
        data: null,
        error: {
          name: "validation_error",
          message: "The domain kltn.vn is not verified on Resend",
        },
      });

      const result = await sendTransactionalEmail({
        to: "client@example.com",
        subject: "Kiểm tra lỗi domain",
        html: "<p>Nội dung</p>",
        text: "Nội dung",
      });

      expect(result.sent).toBe(false);
      expect(result.errorCode).toBe("PROVIDER_ERROR");
      expect(result.reason).toContain("not verified");
    });

    it("bắt ngoại lệ và không ném unhandled exception khi network bị sập", async () => {
      mockSend.mockRejectedValueOnce(new Error("Resend API connection timeout"));

      const result = await sendTransactionalEmail({
        to: "client@example.com",
        subject: "Kiểm tra timeout",
        html: "<p>Nội dung</p>",
        text: "Nội dung",
      });

      expect(result.sent).toBe(false);
      expect(result.errorCode).toBe("PROVIDER_ERROR");
      expect(result.reason).toBe("Resend API connection timeout");
    });
  });

  describe("6. Tiện ích helper getAppUrl", () => {
    it("fallback về localhost nếu không cấu hình APP_URL", () => {
      delete process.env.APP_URL;
      delete process.env.NEXTAUTH_URL;

      expect(getAppUrl("/set-password/token123")).toBe("http://localhost:3000/set-password/token123");
    });

    it("sử dụng APP_URL đã cấu hình và xử lý dấu gạch chéo chuẩn xác", () => {
      process.env.APP_URL = "https://erp.kltn.vn/";

      expect(getAppUrl("reset-password?token=abc")).toBe("https://erp.kltn.vn/reset-password?token=abc");
      expect(getAppUrl("/dashboard")).toBe("https://erp.kltn.vn/dashboard");
    });
  });
});
