import type { ChatMessageItem } from "./types";

type ApiResponse<T> = {
  success: boolean;
  data?: T;
  message?: string;
  code?: string;
};

export class ApiRequestError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
  }
}

export function isGoogleMeetReconnectError(error: unknown) {
  return error instanceof ApiRequestError
    && (error.code === "GOOGLE_OAUTH_NOT_CONNECTED" || error.code === "GOOGLE_OAUTH_RECONNECT_REQUIRED");
}

export async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const response = await fetch(input, {
    ...init,
    headers: {
      ...(init?.body && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;

  if (!response.ok || !payload?.success || payload.data === undefined) {
    throw new ApiRequestError(payload?.message ?? "Không thể kết nối tới máy chủ.", payload?.code);
  }
  return payload.data;
}

export function requestDirectMeetInvitation(conversationId: string) {
  return requestJson<ChatMessageItem>(`/api/chat/conversations/${encodeURIComponent(conversationId)}/meet`, {
    method: "POST",
  });
}
