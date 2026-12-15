import { z } from "zod";
import { getMobileAuthUser, mobileError } from "@/lib/mobile-auth";
import { AppError } from "@/lib/errors";

export function validationFailure(message: string) {
  return mobileError("INVALID_INPUT", message, 400);
}
export async function withMobileLead(
  request: Request,
  handler: (user: NonNullable<Awaited<ReturnType<typeof getMobileAuthUser>>>) => Promise<Response>,
) {
  try {
    const user = await getMobileAuthUser(request);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập.", 401);
    const response = await handler(user);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    if (error instanceof z.ZodError) return validationFailure(error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
    if (error instanceof SyntaxError) return validationFailure("Dữ liệu không hợp lệ.");
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý cơ hội bán hàng.", 500);
  }
}
