import { z } from "zod";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { ValidationError } from "@/lib/errors";
import { withMobileLeave } from "@/modules/hr/mobile-leave";
import { getLeaveDraft, LEAVE_FILE_LIMIT, LeaveIdSchema, readLeaveUpload, uploadLeaveEvidence } from "@/modules/hr/leave-drafts";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLeave(request, async actor => {
    const id = LeaveIdSchema.parse((await params).id);
    await getLeaveDraft(actor, id);
    const length = Number(request.headers.get("content-length"));
    if (length > LEAVE_FILE_LIMIT + 65536) throw new ValidationError("Mỗi tệp không được vượt quá 10 MB.");
    const form = await readLeaveUpload(request);
    const file = form.get("file");
    if (!(file instanceof File) || form.getAll("file").length !== 1 || file.size > LEAVE_FILE_LIMIT) throw new ValidationError("Vui lòng chọn một tệp không quá 10 MB.");
    const revision = z.coerce.number().int().min(1).parse(form.get("revision"));
    return mobileSuccess(await uploadLeaveEvidence(actor, id, revision, { name: file.name, type: file.type, buffer: Buffer.from(await file.arrayBuffer()) }), "Đã đính kèm tài liệu.", 201);
  });
}
