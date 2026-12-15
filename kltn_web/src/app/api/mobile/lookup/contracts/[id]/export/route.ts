import { z } from "zod";
import { mobileError, mobileOptions } from "@/lib/mobile-auth";
import { withMobileLookup } from "@/modules/crm/mobile-lookup";
import { renderContractDocForDownload } from "@/modules/contract/service";
import { convertDocxToPdf, isDocxToPdfAvailable } from "@/lib/docx-to-pdf";
import { contractFile } from "../../file-response";

export const runtime = "nodejs";
export const OPTIONS = mobileOptions;
const querySchema = z.object({ id: z.string().min(1).max(128), format: z.enum(["docx", "pdf"]).default("docx") });
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLookup(request, "contracts.view", async user => {
    const parsed = querySchema.safeParse({ ...(await params), format: new URL(request.url).searchParams.get("format") ?? undefined });
    if (!parsed.success) return mobileError("INVALID_INPUT", "Định dạng văn bản không hợp lệ.", 400);
    const { id, format } = parsed.data;
    const file = await renderContractDocForDownload({ userId: user.id, role: user.role, roles: [] }, id);
    if (format === "docx") return contractFile(file.bytes, file.name, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    if (!isDocxToPdfAvailable()) return mobileError("PDF_UNAVAILABLE", "Máy chủ chưa hỗ trợ xuất PDF. Bạn có thể tải Word.", 503);
    return contractFile(await convertDocxToPdf(file.bytes), file.name.replace(/\.docx$/i, ".pdf"), "application/pdf");
  });
}
