import { unstable_rethrow } from "next/navigation";
import { toUserMessage, type AppError } from "@/lib/errors";

// ============================================================
// runSafe / withAction — bọc server action: chạy logic, bắt AppError
// trả về kết quả tiếng Việt cho useActionState; re-throw tín hiệu redirect/notFound
// của Next (KHÔNG được nuốt).
// ============================================================

export type ActionState<T = unknown> =
  | { ok: true; data?: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export const ACTION_IDLE: ActionState = { ok: true };

/// Bọc hàm action (nhận FormData) thành dạng dùng cho useActionState:
///   const [state, formAction, pending] = useActionState(action, ACTION_IDLE)
export function withAction<T>(
  fn: (fd: FormData) => Promise<T>,
): (prev: ActionState<T>, fd: FormData) => Promise<ActionState<T>> {
  return async (_prev, fd) => {
    try {
      const data = await fn(fd);
      return { ok: true, data };
    } catch (e) {
      // redirect()/notFound() ném có chủ đích — phải để Next xử lý.
      unstable_rethrow(e);
      const err = e as AppError;
      return {
        ok: false,
        error: toUserMessage(e),
        fieldErrors: err?.fieldErrors,
      };
    }
  };
}

/// Chạy thân action trong try/catch → trả ActionState (client toast theo {ok,error}).
/// Dùng TRONG action mệnh lệnh: `export async function x(id){ return runSafe(async()=>{...}) }`.
/// Giữ action là async function thường (an toàn với "use server"). Re-throw redirect/notFound.
export async function runSafe<T>(fn: () => Promise<T>): Promise<ActionState<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (e) {
    unstable_rethrow(e);
    const err = e as AppError;
    return { ok: false, error: toUserMessage(e), fieldErrors: err?.fieldErrors };
  }
}
