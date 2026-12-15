import { z } from "zod";
import { mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { listLookupContracts, withMobileLookup } from "@/modules/crm/mobile-lookup";

const Query = z.object({ q: z.string().trim().max(100).default(""),
  status: z.enum(["DRAFT", "ACTIVE", "EXPIRED", "TERMINATED", "RENEWED"]).optional(),
  contractType: z.enum(["DINH_KY", "VU_VIEC"]).optional(),
  docType: z.enum(["HOP_DONG", "PHU_LUC"]).optional(),
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) });

export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileLookup(request, "contracts.view", async actor => {
    const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return mobileError("INVALID_INPUT", "Tham số tra cứu không hợp lệ.", 422);
    const { q, page, limit, ...filters } = query.data;
    return mobileSuccess(await listLookupContracts(actor, q, page, limit, filters));
  });
}
