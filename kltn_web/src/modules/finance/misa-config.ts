import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";

// Test gateway only. Business identity and series come from the configured account.
export const MISA_BASE_URL = "https://developer.misa.vn/apis/itg/meinvoice";
const configSchema = z.object({
  clientId: z.string().trim().min(1), clientSecret: z.string().trim().min(1),
  taxCode: z.string().trim().regex(/^(?:\d{10}|\d{12}|\d{10}-?\d{3})$/), username: z.string().trim().min(1), password: z.string().min(1),
  series: z.string().regex(/^1K\d{2}T[A-Z]{2}$/), certificateSerial: z.string().trim().regex(/^[A-Fa-f0-9]+$/),
});
export function getMisaConfig() {
  if (process.env.MISA_TEST_ENABLED !== "true") throw new Error("MISA test chưa bật. Xem docs/finance-misa-test.md để cấu hình.");
  const parsed = configSchema.safeParse({
    clientId: process.env.MISA_TEST_CLIENT_ID, clientSecret: process.env.MISA_TEST_CLIENT_SECRET,
    taxCode: process.env.MISA_TEST_TAX_CODE, username: process.env.MISA_TEST_USERNAME, password: process.env.MISA_TEST_PASSWORD,
    series: process.env.MISA_TEST_SERIES, certificateSerial: process.env.MISA_TEST_CERTIFICATE_SERIAL,
  });
  if (!parsed.success) throw new Error("Cấu hình MISA test thiếu hoặc không hợp lệ. Kiểm tra tài khoản, mã số thuế, ký hiệu và chứng thư MISA cấp cho môi trường kiểm thử.");
  return { ...parsed.data, accountKey: createHash("sha256").update(JSON.stringify([parsed.data.taxCode, parsed.data.clientId, parsed.data.username])).digest("hex") };
}
export type MisaConfig = ReturnType<typeof getMisaConfig>;
