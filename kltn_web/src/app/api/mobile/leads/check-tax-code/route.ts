import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { checkMobileLeadTax, mobileTaxCode } from "@/modules/sales/mobile-leads";
import { withMobileLead } from "../request";

export const OPTIONS = mobileOptions;
export async function GET(request: Request) {
  return withMobileLead(request, async user => {
    const value = mobileTaxCode.parse(new URL(request.url).searchParams.get("value"));
    return mobileSuccess(await checkMobileLeadTax(user, value));
  });
}
