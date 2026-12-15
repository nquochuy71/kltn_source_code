import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileLeave } from "@/modules/hr/mobile-leave";
import { PreviewLeaveRequestSchema, previewMyLeaveRequest } from "@/modules/hr/leave-service";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileLeave(request, async actor => {
    const query = PreviewLeaveRequestSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return mobileSuccess(await previewMyLeaveRequest(actor, query));
  });
}
