import { revalidatePath } from "next/cache";
import { createLead } from "@/modules/sales/lead-intake";
import { listMobileLeads, mobileLeadFilters, mobileLeadInput } from "@/modules/sales/mobile-leads";
import { withMobileLead, validationFailure } from "./request";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { hasEffectivePermission } from "@/lib/rbac";

export const OPTIONS = mobileOptions;
export async function GET(request: Request) {
  return withMobileLead(request, async user => {
    const params = new URL(request.url).searchParams;
    if (params.get("access") === "1") return mobileSuccess({ canView: await hasEffectivePermission(user.id, "sales.view", user.role) });
    const input = mobileLeadFilters.parse(Object.fromEntries(params));
    return mobileSuccess(await listMobileLeads(user, input));
  });
}
export async function POST(request: Request) {
  return withMobileLead(request, async user => {
    const input = mobileLeadInput.parse(await request.json());
    const form = new FormData();
    for (const [key, value] of Object.entries(input)) if (value) form.set(key, value);
    form.set("title", `Nhu cầu dịch vụ - ${input.companyName}`);
    const result = await createLead(user, form, true);
    if (!result.success || !result.leadId) return validationFailure(result.error || "Không thể tạo cơ hội.");
    revalidatePath("/sales");
    return mobileSuccess({ id: result.leadId }, result.message, 201);
  });
}
