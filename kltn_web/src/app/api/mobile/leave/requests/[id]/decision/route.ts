import { z } from "zod";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileLeave } from "@/modules/hr/mobile-leave";
import { decideLeaveRequest } from "@/modules/hr/leave-service";

const Input = z.object({ status: z.enum(["APPROVED", "REJECTED"]), rejectReason: z.string().max(1000).optional(), expectedUpdatedAt: z.string().datetime().optional() }).strict();
export const runtime = "nodejs";
export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLeave(request, async actor => {
    const { id } = await params;
    const input = Input.parse(await request.json());
    const result = await decideLeaveRequest(actor, { ...input, requestId: z.string().trim().min(1).max(191).parse(id) });
    return mobileSuccess(null, result.message);
  });
}
