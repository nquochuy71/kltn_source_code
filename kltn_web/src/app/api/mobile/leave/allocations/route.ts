import { z } from "zod";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileLeave } from "@/modules/hr/mobile-leave";
import { listLeaveAllocations } from "@/modules/hr/leave-allocation-service";

export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileLeave(request, async actor => {
    const page = z.coerce.number().int().min(1).max(100000).parse(new URL(request.url).searchParams.get("page") || 1);
    return mobileSuccess(await listLeaveAllocations(actor, { mine: true, page }));
  });
}
