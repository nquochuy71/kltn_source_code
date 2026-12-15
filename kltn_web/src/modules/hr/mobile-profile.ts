import { getMobileAuthSession, mobileError } from "@/lib/mobile-auth";
import { ProfileInputError } from "./profile-service";

// The owner always comes from the verified session, never from the request body.
export async function withMobileProfile(request: Request, handler: (userId: string, sessionId: string) => Promise<Response>) {
  try {
    const session = await getMobileAuthSession(request);
    if (!session) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    const response = await handler(session.user.id, session.sessionId);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof ProfileInputError) {
      return mobileError(error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT", error.message, error.status);
    }
    if (error instanceof SyntaxError) return mobileError("INVALID_INPUT", "Nội dung JSON không hợp lệ.", 400);
    console.error("Mobile profile error:", error);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý hồ sơ. Vui lòng thử lại.", 500);
  }
}
