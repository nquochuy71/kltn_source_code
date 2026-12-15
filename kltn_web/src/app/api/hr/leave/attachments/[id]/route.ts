import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { downloadLeaveEvidence, LeaveIdSchema, validateLeaveEvidence } from "@/modules/hr/leave-drafts";
import { canPreviewLeaveEvidence } from "@/modules/hr/leave-evidence-display";

export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getActor();
    if (!actor) return Response.json({ error: "Vui lòng đăng nhập." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
    const parsed = LeaveIdSchema.safeParse((await params).id);
    if (!parsed.success) return Response.json({ error: "Mã tài liệu không hợp lệ." }, { status: 422, headers: { "Cache-Control": "private, no-store" } });
    const file = await downloadLeaveEvidence(actor, parsed.data, request.signal, true);
    const preview = new URL(request.url).searchParams.get("preview") === "1";
    if (preview) {
      if (!canPreviewLeaveEvidence(file.contentType)) throw new AppError("UNSUPPORTED_MEDIA_TYPE", "Tệp này cần được tải về để xem.", 415);
      validateLeaveEvidence({ name: file.name, type: file.contentType, buffer: file.buffer });
    }
    return new Response(new Uint8Array(file.buffer), { headers: {
      "Content-Type": file.contentType, "Content-Length": String(file.buffer.length),
      "Content-Disposition": `${preview ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN", "Cross-Origin-Resource-Policy": "same-origin",
    } });
  } catch (error) { return Response.json({ error: error instanceof AppError ? error.userMessage : "Không thể tải tài liệu." }, { status: error instanceof AppError ? error.httpStatus : 500, headers: { "Cache-Control": "private, no-store" } }); }
}
