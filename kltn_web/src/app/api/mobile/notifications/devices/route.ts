import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getMobileAuthSession, mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { registerPushDevice, unregisterPushDevice } from "@/modules/notifications/push-devices";

export async function OPTIONS() { return mobileOptions(); }
async function handle(request: Request, remove: boolean) {
  let response: Response;
  try {
    const auth = await getMobileAuthSession(request);
    if (!auth) response = mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    else {
      const body: unknown = await request.json();
      const data = await (remove ? unregisterPushDevice : registerPushDevice)(auth.user.id, auth.sessionId, body);
      response = mobileSuccess(data);
    }
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) response = mobileError("INVALID_INPUT", "Thông tin thiết bị không hợp lệ.", 422);
    else if (error instanceof AppError) response = mobileError(error.code, error.userMessage, error.httpStatus);
    else response = mobileError("INTERNAL_SERVER_ERROR", "Không thể cập nhật thông báo đẩy. Vui lòng thử lại.", 500);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export async function POST(request: Request) { return handle(request, false); }
export async function DELETE(request: Request) { return handle(request, true); }
