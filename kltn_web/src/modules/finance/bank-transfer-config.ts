import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

export type SePayTestConfig = {
  environment: "TEST";
  bankName: string;
  accountNumber: string;
  holderName: string;
  apiKey: string;
};

// This first integration deliberately cannot enable Live or use Gateway merchant credentials.
const configurationSchema = z.object({
  bankName: z.enum(["MBBank", "Vietcombank", "Techcombank", "TPBank", "ACB"], {
    error: "SEPAY_TEST_BANK phải là MBBank, Vietcombank, Techcombank, TPBank hoặc ACB; bản test chưa hỗ trợ ngân hàng bắt buộc VA.",
  }),
  accountNumber: z.string().trim().regex(/^[A-Za-z0-9]{6,34}$/, "SEPAY_TEST_ACCOUNT_NUMBER phải là tài khoản giả lập được tạo trong SePay Test mode."),
  holderName: z.string().trim().min(1).max(100),
  apiKey: z.string().min(32, "SEPAY_TEST_WEBHOOK_API_KEY phải có ít nhất 32 ký tự.").max(256)
    .regex(/^\S+$/, "SEPAY_TEST_WEBHOOK_API_KEY không được chứa khoảng trắng."),
});

export function getSePayTestConfig(env: Record<string, string | undefined> = process.env): SePayTestConfig {
  if (env.SEPAY_TEST_ENABLED !== "true") {
    throw new Error("Chuyển khoản SePay test chưa bật. Cấu hình biến môi trường theo docs/finance-sepay-test.md.");
  }
  const parsed = configurationSchema.safeParse({
    bankName: env.SEPAY_TEST_BANK,
    accountNumber: env.SEPAY_TEST_ACCOUNT_NUMBER,
    holderName: env.SEPAY_TEST_ACCOUNT_HOLDER || "TAI KHOAN THU NGHIEM",
    apiKey: env.SEPAY_TEST_WEBHOOK_API_KEY,
  });
  if (!parsed.success) {
    // Never include received values or the complete Zod error (which may contain a secret).
    throw new Error(`Cấu hình SePay Test mode chưa hợp lệ: ${parsed.error.issues[0]?.message ?? "thiếu biến môi trường"}`);
  }
  return { environment: "TEST", ...parsed.data };
}

export function verifySePayApiKey(authorization: string | null, apiKey: string): boolean {
  if (!authorization || apiKey.length < 32) return false;
  const match = /^Apikey ([^\r\n]+)$/i.exec(authorization);
  if (!match) return false;
  const received = Buffer.from(match[1], "utf8");
  const expected = Buffer.from(apiKey, "utf8");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function buildSePayQrUrl(config: SePayTestConfig, request: { code: string; amount: string }): string {
  if (!/^KL[A-F0-9]{16}$/.test(request.code)) throw new Error("Mã thanh toán không hợp lệ.");
  if (!/^\d+$/.test(request.amount)) throw new Error("Số tiền QR phải là số nguyên VND.");
  const amount = BigInt(request.amount);
  if (amount < 1_000n || amount > 499_000_000n) {
    throw new Error("SePay Test mode hỗ trợ số tiền từ 1.000 đến 499.000.000 VND. Không tạo QR cho số tiền ngoài giới hạn này.");
  }
  const url = new URL("https://vietqr.app/img");
  url.searchParams.set("acc", config.accountNumber);
  url.searchParams.set("bank", config.bankName);
  url.searchParams.set("amount", amount.toString());
  url.searchParams.set("des", request.code);
  url.searchParams.set("template", "compact");
  url.searchParams.set("holder", config.holderName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D"));
  return url.toString();
}
