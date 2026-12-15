import { z } from "zod";
import { mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getLookupContract, withMobileLookup } from "@/modules/crm/mobile-lookup";

const Id = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);

export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLookup(request, "contracts.view", async actor => {
    const id = Id.safeParse((await params).id);
    if (!id.success) return mobileError("INVALID_INPUT", "Mã hợp đồng không hợp lệ.", 422);
    const contract = await getLookupContract(actor, id.data);
    return contract ? mobileSuccess(contract) : mobileError("NOT_FOUND", "Không tìm thấy hợp đồng trong phạm vi truy cập.", 404);
  });
}
