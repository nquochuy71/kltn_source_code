import { AppError } from "@/lib/errors";

export const GOOGLE_MEET_CREATE_SCOPE = "https://www.googleapis.com/auth/meetings.space.created";

export function hasGoogleMeetScope(scope: string | null | undefined) {
  return Boolean(scope?.split(/\s+/).includes(GOOGLE_MEET_CREATE_SCOPE));
}

export function requireGoogleMeetScope(scope: string | null | undefined) {
  if (!hasGoogleMeetScope(scope)) {
    throw new AppError(
      "GOOGLE_OAUTH_RECONNECT_REQUIRED",
      "Bạn chưa cấp quyền tạo phòng Google Meet. Vui lòng cấp quyền lại và tích chọn quyền Google Meet trước khi bấm Tiếp tục.",
      409,
    );
  }
}
