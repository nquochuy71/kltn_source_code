import { z } from "zod";
import type { Actor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { getMobileAuthUser, mobileError } from "@/lib/mobile-auth";
import { getUserRoles } from "@/lib/rbac";
import { CalendarFeedInputSchema } from "./schema";

export const calendarEventId = z.string().cuid();
export const calendarRevision = z.iso.datetime().transform(value => new Date(value));
export const mobileCalendarFeedQuery = z.object({
  from: z.string(), to: z.string(), scope: z.string().optional(),
  personalOnly: z.enum(["true", "false"]).transform(value => value === "true").optional(),
}).pipe(CalendarFeedInputSchema);

export async function withMobileCalendar(request: Request, run: (actor: Actor) => Promise<Response>) {
  let response: Response;
  try {
    const user = await getMobileAuthUser(request);
    response = user
      ? await run({ userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) })
      : mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục.", 401);
  } catch (error) {
    if (error instanceof AppError) response = mobileError(error.code, error.userMessage, error.httpStatus);
    else if (error instanceof z.ZodError) response = mobileError("INVALID_INPUT", error.issues[0]?.message ?? "Dữ liệu lịch không hợp lệ.", 422);
    else if (error instanceof SyntaxError) response = mobileError("INVALID_INPUT", "Nội dung JSON không hợp lệ.", 400);
    else response = mobileError("INTERNAL_SERVER_ERROR", "Không thể xử lý lịch trình. Vui lòng thử lại.", 500);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
