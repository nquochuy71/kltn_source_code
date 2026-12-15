import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { LeaveListQuery, leavePagination, withMobileLeave } from "@/modules/hr/mobile-leave";
import { getLeaveApprovalRequests } from "@/modules/hr/leave-service";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileLeave(request, async actor => {
    const query = LeaveListQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    const result = await getLeaveApprovalRequests(actor, query.status, query);
    return mobileSuccess({ ...result.data, pagination: leavePagination(query, result.data.counts) });
  });
}
