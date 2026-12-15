import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors";
import type { ZodError } from "zod";

export function chatValidationError(error: ZodError) {
  return NextResponse.json(
    {
      success: false,
      message: error.issues[0]?.message ?? "Dữ liệu không hợp lệ.",
    },
    { status: 422 },
  );
}

export function chatApiError(error: unknown, fallbackMessage: string) {
  if (error instanceof AppError) {
    return NextResponse.json(
      { success: false, message: error.userMessage, code: error.code },
      { status: error.httpStatus },
    );
  }

  return NextResponse.json(
    { success: false, message: fallbackMessage },
    { status: 500 },
  );
}

export function chatUnauthorized() {
  return NextResponse.json(
    { success: false, message: "Vui lòng đăng nhập để sử dụng trò chuyện nội bộ." },
    { status: 401 },
  );
}
