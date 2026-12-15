import { z } from "zod";
import { mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getLookupCustomer, withMobileLookup } from "@/modules/crm/mobile-lookup";

const Id = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);

export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLookup(request, "crm.view", async actor => {
    const id = Id.safeParse((await params).id);
    if (!id.success) return mobileError("INVALID_INPUT", "Mã khách hàng không hợp lệ.", 422);
    const customer = await getLookupCustomer(actor, id.data);
    return customer ? mobileSuccess(customer) : mobileError("NOT_FOUND", "Không tìm thấy khách hàng trong phạm vi truy cập.", 404);
  });
}
