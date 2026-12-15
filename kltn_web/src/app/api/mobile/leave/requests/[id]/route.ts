import { z } from "zod";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileLeave } from "@/modules/hr/mobile-leave";
import { getLeaveRequestDetail } from "@/modules/hr/leave-service";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLeave(request, async actor => {
    const id = z.string().trim().min(1).max(191).parse((await params).id);
    return mobileSuccess(await getLeaveRequestDetail(actor, id));
  });
}
