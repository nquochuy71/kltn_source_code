import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileLeave } from "@/modules/hr/mobile-leave";
import { ChangeLeaveRequestSchema, changeLeaveRequest } from "@/modules/hr/leave-service";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return withMobileLeave(request, async actor => {
    const { id } = await context.params;
    const body = ChangeLeaveRequestSchema.parse({ ...await request.json(), requestId: id });
    const result = await changeLeaveRequest(actor, body);
    return mobileSuccess(null, result.message);
  });
}
