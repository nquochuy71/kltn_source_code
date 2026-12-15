import { z } from "zod";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileLeave } from "@/modules/hr/mobile-leave";
import { downloadLeaveEvidence, LeaveIdSchema, removeLeaveEvidence } from "@/modules/hr/leave-drafts";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, context: Context) {
  return withMobileLeave(request, async actor => {
    const file = await downloadLeaveEvidence(actor, LeaveIdSchema.parse((await context.params).id), request.signal);
    return mobileSuccess({ name: file.name, contentType: file.contentType, base64: file.buffer.toString("base64") });
  });
}
export async function DELETE(request: Request, context: Context) {
  return withMobileLeave(request, async actor => {
    const { revision } = z.object({ revision: z.number().int().min(1) }).strict().parse(await request.json());
    return mobileSuccess(await removeLeaveEvidence(actor, LeaveIdSchema.parse((await context.params).id), revision));
  });
}
