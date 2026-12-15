import { auditAuth } from "@/lib/audit";
import { z } from "zod";
import { mobileSuccess, mobileOptions, mobileError, revokeMobileSession } from "@/lib/mobile-auth";

const LogoutSchema = z.object({ refreshToken: z.string().min(1) });

export async function OPTIONS() {
  return mobileOptions();
}

export async function POST(req: Request) {
  try {
    const parsed = LogoutSchema.safeParse(await req.json());
    if (!parsed.success) return mobileError("INVALID_INPUT", "Vui lòng cung cấp refreshToken", 400);
    if (!await revokeMobileSession(parsed.data.refreshToken, (userId) =>
      auditAuth("mobile", "logout", { userId, headers: req.headers })
    )) {
      return mobileError("INVALID_REFRESH_TOKEN", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn", 401);
    }
    return mobileSuccess(null, "Đăng xuất thành công");
  } catch (error) {
    if (error instanceof SyntaxError) return mobileError("INVALID_INPUT", "JSON không hợp lệ", 400);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể thu hồi phiên lúc này. Vui lòng thử lại.", 500);
  }
}
