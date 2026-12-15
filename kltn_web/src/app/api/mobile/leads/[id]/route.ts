import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getMobileLead, mobileLeadId } from "@/modules/sales/mobile-leads";
import { withMobileLead } from "../request";

export const OPTIONS = mobileOptions;
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLead(request, async user => mobileSuccess(await getMobileLead(user, mobileLeadId.parse((await params).id))));
}
