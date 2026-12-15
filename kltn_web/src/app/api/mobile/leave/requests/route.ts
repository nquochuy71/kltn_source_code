import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { LeaveListQuery, leavePagination, withMobileLeave } from "@/modules/hr/mobile-leave";
import { CreateLeaveRequestSchema, createMyLeaveRequest, getLeaveContext, getMyLeaveRequests } from "@/modules/hr/leave-service";

export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileLeave(request, async actor => {
    const query = LeaveListQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    const [result, context] = await Promise.all([getMyLeaveRequests(actor, query.status, query), getLeaveContext(actor)]);
    return mobileSuccess({ ...result.data, ...context, pendingDays: result.data.balance.pendingDays, pagination: leavePagination(query, result.data.counts) });
  });
}
export async function POST(request: Request) {
  return withMobileLeave(request, async actor => {
    const input = CreateLeaveRequestSchema.strict().parse(await request.json());
    const result = await createMyLeaveRequest(actor, input);
    return mobileSuccess(result.data, result.message, 201);
  });
}
