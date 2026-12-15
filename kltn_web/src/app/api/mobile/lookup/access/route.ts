import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { lookupAccess, withMobileLookup } from "@/modules/crm/mobile-lookup";

export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileLookup(request, null, async actor => mobileSuccess(await lookupAccess(actor)));
}
