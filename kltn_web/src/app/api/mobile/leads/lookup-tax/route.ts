import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { lookupTaxPayer } from "@/modules/sales/lead-intake";
import { mobileTaxCode } from "@/modules/sales/mobile-leads";
import { requireLeadAccess } from "@/modules/sales/access";
import { validationFailure, withMobileLead } from "../request";

export const OPTIONS = mobileOptions;
export async function GET(request: Request) {
  return withMobileLead(request, async user => {
    await requireLeadAccess(user.id, user.role, "sales.create");
    const code = mobileTaxCode.parse(new URL(request.url).searchParams.get("taxCode"));
    const result = await lookupTaxPayer(user, code, false);
    if (!result.success || !result.data) return validationFailure(result.error ?? "Không tìm thấy thông tin thuế.");
    const { name, address, taxDepartment, legalRep, status } = result.data;
    return mobileSuccess({ name, address, taxDepartment, legalRep, status, warning: result.warning });
  });
}
