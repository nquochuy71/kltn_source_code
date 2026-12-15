import { mobileOptions } from "@/lib/mobile-auth";
import { mobileLeadId } from "@/modules/sales/mobile-leads";
import { exportQuoteDocx } from "@/modules/sales/quote-render";
import { validationFailure, withMobileLead } from "../../request";

export const OPTIONS = mobileOptions;
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLead(request, async user => {
    const result = await exportQuoteDocx(user, mobileLeadId.parse((await params).id), undefined, true);
    if (!result.success || !result.base64) return validationFailure(result.error ?? "Không thể xuất báo giá.");
    const headers = new Headers(mobileOptions().headers);
    headers.set("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    headers.set("Content-Disposition", `attachment; filename="${result.filename}"`);
    headers.set("Access-Control-Expose-Headers", "Content-Disposition");
    headers.set("Cache-Control", "private, no-store");
    return new Response(Buffer.from(result.base64, "base64"), { headers });
  });
}
