import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileLeave } from "@/modules/hr/mobile-leave";
import { deleteLeaveDraft, getLeaveDraft, LeaveIdSchema, saveLeaveDraft } from "@/modules/hr/leave-drafts";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, context: Context) {
  return withMobileLeave(request, async actor => mobileSuccess(await getLeaveDraft(actor, LeaveIdSchema.parse((await context.params).id))));
}
export async function PUT(request: Request, context: Context) {
  return withMobileLeave(request, async actor => mobileSuccess(await saveLeaveDraft(actor, LeaveIdSchema.parse((await context.params).id), await request.json()), "Đã lưu bản nháp."));
}
export async function DELETE(request: Request, context: Context) {
  return withMobileLeave(request, async actor => {
    await deleteLeaveDraft(actor, LeaveIdSchema.parse((await context.params).id));
    return mobileSuccess(null, "Đã xóa bản nháp.");
  });
}
