// ============================================================
// Lỗi nghiệp vụ có kiểu (AppError) — service ném, adapter dịch sang
// thông báo tiếng Việt cho người dùng. KHÔNG lộ lỗi kỹ thuật/Prisma.
// ============================================================

export class AppError extends Error {
  /// Mã định danh để log/test (vd "FORBIDDEN").
  readonly code: string;
  /// HTTP status tương ứng (cho API route).
  readonly httpStatus: number;
  /// Thông báo an toàn để hiển thị cho người dùng (tiếng Việt).
  readonly userMessage: string;
  /// Lỗi theo từng field (validation).
  readonly fieldErrors?: Record<string, string>;

  constructor(
    code: string,
    userMessage: string,
    httpStatus = 400,
    fieldErrors?: Record<string, string>,
  ) {
    super(`${code}: ${userMessage}`);
    this.name = "AppError";
    this.code = code;
    this.userMessage = userMessage;
    this.httpStatus = httpStatus;
    this.fieldErrors = fieldErrors;
  }
}

export class ForbiddenError extends AppError {
  constructor(userMessage = "Bạn không có quyền thực hiện thao tác này") {
    super("FORBIDDEN", userMessage, 403);
    this.name = "ForbiddenError";
  }
}

export class ValidationError extends AppError {
  constructor(
    userMessage = "Dữ liệu không hợp lệ",
    fieldErrors?: Record<string, string>,
  ) {
    super("VALIDATION", userMessage, 422, fieldErrors);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends AppError {
  constructor(userMessage = "Không tìm thấy dữ liệu") {
    super("NOT_FOUND", userMessage, 404);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends AppError {
  constructor(userMessage = "Dữ liệu bị trùng") {
    super("CONFLICT", userMessage, 409);
    this.name = "ConflictError";
  }
}

/// Dịch bất kỳ lỗi nào thành thông báo tiếng Việt an toàn (không lộ chi tiết kỹ thuật).
export function toUserMessage(e: unknown): string {
  if (e instanceof AppError) return e.userMessage;
  
  // Prisma unique constraint (P2002) → trùng dữ liệu
  if (e && typeof e === "object" && "code" in e) {
    const code = (e as { code?: string }).code;
    if (code === "P2002") return "Dữ liệu đã tồn tại (bị trùng)";
    if (code === "P2025") return "Không tìm thấy dữ liệu";
  }
  return "Đã có lỗi xảy ra, vui lòng thử lại.";
}
