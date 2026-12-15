import { NextRequest } from "next/server";
import { z } from "zod";
import {
  refreshMobileSession,
  mobileSuccess,
  mobileError,
  mobileOptions,
} from "@/lib/mobile-auth";

const RefreshSchema = z.object({
  refreshToken: z.string().min(1, "Vui lòng cung cấp refreshToken"),
});

export async function OPTIONS() {
  return mobileOptions();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = RefreshSchema.safeParse(body);

    if (!parsed.success) {
      return mobileError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message || "Thiếu refreshToken",
        400
      );
    }

    const result = await refreshMobileSession(parsed.data.refreshToken);
    if (result.error === "ACCOUNT_DISABLED") {
      return mobileError(
        "ACCOUNT_DISABLED",
        "Tài khoản không tồn tại hoặc đã bị khóa",
        403
      );
    }

    if (result.error) return mobileError("INVALID_REFRESH_TOKEN", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn", 401);
    const tokens = result.tokens;

    return mobileSuccess(
      {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      },
      "Làm mới token thành công"
    );
  } catch (error) {
    if (error instanceof SyntaxError) return mobileError("INVALID_INPUT", "JSON không hợp lệ", 400);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể làm mới phiên lúc này. Vui lòng thử lại.", 500);
  }
}
