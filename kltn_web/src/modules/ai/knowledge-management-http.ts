import "server-only";
import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { AppError, ForbiddenError, ValidationError } from "@/lib/errors";
import { requireKnowledgeManager } from "./knowledge-management-access";
import { KnowledgeDuplicateError } from "./knowledge-management";
import { KNOWLEDGE_MAX_CHARACTERS } from "./knowledge-ingestion-schema";
import { ZodError } from "zod";

export async function knowledgeRouteUser(request?: Request) {
  if (request && request.method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new ForbiddenError("Nguồn yêu cầu không hợp lệ.");
  }
  const actor = await getActor();
  if (!actor) throw new AppError("UNAUTHORIZED", "Vui lòng đăng nhập để quản lý kho tri thức.", 401);
  await requireKnowledgeManager(actor.userId);
  return actor.userId;
}
export function knowledgeRouteError(error: unknown) {
  if (error instanceof ZodError) error = new ValidationError("Thông tin tài liệu hoặc số trang không hợp lệ.");
  return NextResponse.json({ success: false,
    message: error instanceof AppError ? error.userMessage : "Không thể xử lý tài liệu tri thức. Vui lòng thử lại.",
    ...(error instanceof AppError && error.fieldErrors ? { fieldErrors: Object.fromEntries(Object.entries(error.fieldErrors).map(([key, message]) => [key, [message]])) } : {}),
    ...(error instanceof KnowledgeDuplicateError ? { data: { duplicate: error.duplicate } } : {}),
  }, { status: error instanceof AppError ? error.httpStatus : 500 });
}
export async function readKnowledgeJson(request: Request) {
  // Bound real body bytes, including chunked uploads without Content-Length.
  if (!request.headers.get("content-type")?.includes("application/json") || !request.body) throw new ValidationError("Gửi dữ liệu JSON hợp lệ.");
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  let size = 0;
  try {
    while (true) {
      if (signal.aborted) throw new AppError("AI_CANCELLED", "Đã dừng nhận nội dung tài liệu.", 499);
      const { done, value } = await reader.read();
      if (signal.aborted) throw new AppError("AI_CANCELLED", "Đã dừng nhận nội dung tài liệu.", 499);
      if (done) break;
      size += value.byteLength;
      if (size > KNOWLEDGE_MAX_CHARACTERS * 4 + 64 * 1024) { await reader.cancel(); throw new AppError("AI_KNOWLEDGE_TOO_LARGE", "Nội dung gửi lên vượt giới hạn của kho tri thức.", 413); }
      chunks.push(value);
    }
  } finally { signal.removeEventListener("abort", abort); reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; }
  catch { throw new ValidationError("Dữ liệu JSON không hợp lệ."); }
}
