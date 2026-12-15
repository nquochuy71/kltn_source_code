import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getMobileAuthSession, mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { startMobileGoogleOAuth } from "@/modules/google/mobile-oauth";

const InputSchema = z.object({ returnUri: z.string().min(1).max(2048) }).strict();
export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request) {
  let response: Response;
  try {
    const session = await getMobileAuthSession(request);
    if (!session) response = mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để cấp quyền Google.", 401);
    else {
      const { returnUri } = InputSchema.parse(await request.json().catch(() => null));
      response = mobileSuccess(await startMobileGoogleOAuth(session.sessionId, returnUri));
    }
  } catch (error) {
    response = error instanceof z.ZodError ? mobileError("INVALID_INPUT", "Địa chỉ quay lại ứng dụng không hợp lệ.", 422) :
      error instanceof AppError ? mobileError(error.code, error.userMessage, error.httpStatus) :
        mobileError("INTERNAL_SERVER_ERROR", "Không thể bắt đầu cấp quyền Google. Vui lòng thử lại.", 500);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
