import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getMobileAuthUser, mobileError, mobileSuccess } from "@/lib/mobile-auth";
import { buildAiAccessContext } from "./permissions";

export async function requireMobileAi(request: Request) {
  const user = await getMobileAuthUser(request);
  if (!user) throw new AppError("UNAUTHORIZED", "Vui lòng đăng nhập để sử dụng Trợ lý AI.", 401);
  const actor = { userId: user.id, role: user.role, roles: [user.role] };
  return { actor, access: await buildAiAccessContext(actor) };
}
export function mobileAiError(error: unknown) {
  if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
  if (error instanceof z.ZodError || error instanceof SyntaxError) return mobileError("VALIDATION_ERROR", "Dữ liệu yêu cầu không hợp lệ.", 422);
  return mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý yêu cầu AI. Vui lòng thử lại.", 500);
}
export function mobileAiSuccess<T>(data: T, message?: string, status?: number) {
  const response = mobileSuccess(data, message, status);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
