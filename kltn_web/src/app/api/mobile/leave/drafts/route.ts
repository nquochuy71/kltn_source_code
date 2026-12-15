import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { LeaveListQuery, withMobileLeave } from "@/modules/hr/mobile-leave";
import { getLeaveDrafts } from "@/modules/hr/leave-drafts";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileLeave(request, async actor => {
    const { page, limit, search } = LeaveListQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    return mobileSuccess(await getLeaveDrafts(actor, page, limit, search));
  });
}
